// Dunham Field: put one verified invoice into QuickBooks Online as a draft for the office.
//
// "Draft" here means: QuickBooks makes the invoice (or an estimate, see DraftAs) but nobody is
// emailed and nothing is printed. This file never calls QuickBooks' send operation, and it refuses
// to finish if QuickBooks says the invoice was already emailed.
//
// Safety switches, all on the server:
//  - QBO_DRAFTS must equal the linked QuickBooks environment ("sandbox" or "production").
//    Unset or anything else means drafts are off, and nothing is written.
//  - One QuickBooks record per app invoice per company (table qbo_push, unique bill_id+env+realm).
//  - The customer, every item and the tax code are read back from QuickBooks by id and must be
//    active and carry the same name the office picked. Nothing is created in QuickBooks lists.
//  - Line amounts must equal qty x rate, and the total must match the app's total.
//
// Pure logic only: QuickBooks and database calls come in through Io, so tests can fake them.

export type DraftAs = "invoice" | "estimate";

export type DraftLine = {
  item: string;       // QuickBooks item name the office picked (FullyQualifiedName)
  itemId: string;     // its QuickBooks Id, from the lists the app brought in
  desc: string;
  qty: number;
  rate: number;
  amt: number;        // qty x rate, rounded to cents
  tx: boolean;        // taxable
};

export type DraftIn = {
  bill: string;       // app invoice id
  no: string;         // app invoice number, shown in the QuickBooks note
  date: string;       // YYYY-MM-DD
  due: string;        // YYYY-MM-DD
  cust: string;       // QuickBooks customer DisplayName
  custId: string;
  taxCode?: string;
  taxCodeId?: string;
  rate: number;       // tax percent the app used, 0 when none
  sub: number;
  tax: number;
  total: number;
  lines: DraftLine[];
};

export type PushRow = {
  bill_id: string;
  env: string;
  realm: string;
  state: "pending" | "done" | "failed";
  request_id: string;
  payload_hash: string | null;
  attempt: number;
  qbo_type: string | null;
  qbo_id: string | null;
  doc_no: string | null;
  total: number | null;
  pid: string;
  at: string;
  note: string | null;
};

export type Io = {
  env: string;                       // linked environment
  realm: string;
  switchOn: string;                  // value of QBO_DRAFTS
  as: DraftAs;                       // value of QBO_DRAFT_AS: invoice (default) or estimate
  pid: string;
  now: () => number;
  newId: () => string;
  read: (path: string) => Promise<{ status: number; body: any }>;                         // GET from QuickBooks
  post: (path: string, requestId: string, body: unknown) => Promise<{ status: number; body: any }>;
  getPush: (bill: string) => Promise<PushRow | null>;
  claimPush: (row: PushRow) => Promise<"ok" | "taken">;   // insert; "taken" when a row already exists
  updatePush: (bill: string, attempt: number, patch: Partial<PushRow>) => Promise<boolean>; // only if attempt still matches
  deletePush: (bill: string, expected: PushRow) => Promise<void>;
  // The app's own saved copy of the invoice. undefined when it cannot be read, null when it is gone.
  bill?: (id: string) => Promise<BillRow | null | undefined>;
};

export type BillRow = { id: string; data: any; updated_at?: string };

export type Out = { status: number; body: Record<string, unknown> };

const r2 = (x: number) => Math.round((+x || 0) * 100) / 100;
const key = (s: unknown) => String(s ?? "").trim().toLowerCase().replace(/\s+/g, " ");
const isDay = (s: unknown) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + "T00:00:00Z")) &&
  new Date(s + "T00:00:00Z").toISOString().slice(0, 10) === s;
const isId = (s: unknown) => typeof s === "string" && /^\d{1,20}$/.test(s);
const fin = (x: unknown, max = 1e7) => typeof x === "number" && Number.isFinite(x) && Math.abs(x) < max;
const STALE_MS = 2 * 60000;

export const draftsOn = (switchOn: string, env: string) => !!switchOn && switchOn.trim().toLowerCase() === env;

/** Checks what the app sent. Returns the reasons it cannot go, in plain words. */
export function check(d: DraftIn): string[] {
  const why: string[] = [];
  if (!d || typeof d !== "object") return ["Nothing was sent."];
  if (typeof d.bill !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(d.bill)) why.push("The app invoice id is not valid.");
  if (typeof d.no !== "string" || !d.no.trim() || d.no.length > 40) why.push("The app invoice number is missing.");
  if (!isDay(d.date)) why.push("The invoice date is not a real date.");
  if (!isDay(d.due)) why.push("The due date is not a real date.");
  else if (isDay(d.date) && d.due < d.date) why.push("The due date is before the invoice date.");
  if (typeof d.cust !== "string" || !d.cust.trim() || d.cust.length > 100) why.push("No QuickBooks customer picked.");
  if (!isId(d.custId)) why.push("The QuickBooks customer has no QuickBooks id. Bring in QuickBooks lists again.");
  if (!fin(d.rate, 100) || d.rate < 0) why.push("The tax rate is not valid.");
  if (fin(d.rate, 100) && d.rate > 0 && !isId(d.taxCodeId)) why.push("No tax code picked for this site.");
  if (!Array.isArray(d.lines) || !d.lines.length) why.push("No lines on it.");
  else if (d.lines.length > 250) why.push("More than 250 lines. Split the invoice first.");
  else d.lines.forEach((l, i) => {
    const n = "Line " + (i + 1);
    if (!l || typeof l !== "object") { why.push(n + " is empty."); return; }
    if (typeof l.item !== "string" || !l.item.trim()) why.push(n + " has no QuickBooks item.");
    else if (!isId(l.itemId)) why.push(n + ": " + l.item + " has no QuickBooks id. Bring in QuickBooks lists again.");
    if (typeof l.desc !== "string" || l.desc.length > 4000) why.push(n + " has a description that is too long.");
    if (!fin(l.qty) || !fin(l.rate) || !fin(l.amt)) why.push(n + " has an amount that is not a number.");
    else if (Math.abs(r2(l.qty * l.rate) - l.amt) > 0.005) why.push(n + ": " + l.qty + " x " + l.rate + " is not " + l.amt + ".");
    if (typeof l.tx !== "boolean") why.push(n + " does not say if it is taxable.");
  });
  if (!fin(d.sub) || !fin(d.tax) || !fin(d.total)) why.push("The totals are not numbers.");
  else if (Array.isArray(d.lines) && d.lines.length && d.lines.length <= 250 && d.lines.every((l) => l && fin(l.amt))) {
    const sum = r2(d.lines.reduce((a, l) => a + l.amt, 0));
    if (Math.abs(sum - d.sub) > 0.015) why.push("The lines add up to " + sum.toFixed(2) + ", not the subtotal " + d.sub.toFixed(2) + ".");
    if (Math.abs(r2(d.sub + d.tax) - d.total) > 0.015) why.push("Subtotal plus tax is not the total.");
    if (!(d.total > 0.005)) why.push("The total is zero. Nothing to bill.");
  }
  return [...new Set(why)];
}

// Same rules as the app: invoice numbers like 12/14/2026 A become 121426A, and what is taxed.
export const shortNo = (n: unknown) => String(n ?? "").replace(/(\d{1,2})\/(\d{1,2})\/\d\d(\d\d) ?([A-Z]*)/,
  (_x, m, d, y, l) => m.padStart(2, "0") + d.padStart(2, "0") + y + l);
const taxable = (l: any) => +l.price > 0 && !l.proj && !!(l.part || l.bulk || !/^(Labor|Flat rate|Trip charge|Extra work|Install)/.test(l.desc || ""));
const near = (a: unknown, b: unknown, by = 0.005) => Math.abs((+(a as number) || 0) - (+(b as number) || 0)) <= by;

/** Holds what the phone sent against the invoice the app saved. Returns the reasons it cannot go, in plain words.
 *  The office approves what is saved, so a draft only goes when the two say the same thing. */
export function matchBill(d: DraftIn, row: BillRow | null | undefined): string[] {
  if (row === undefined) return ["Could not read this invoice from the app's records. Try again in a minute."];
  const b = row && row.data;
  if (!b || typeof b !== "object" || b.deleted) return ["This invoice is gone from the app. Reload and check it."];
  const wait = "A change on this phone may not have saved yet. Wait for it to sync, then try again.";
  const out: string[] = [];
  if (b.status === "draft") out.push("This invoice is not verified yet. Verify it first.");
  if (b.qbInv) out.push("This invoice already has QuickBooks number " + String(b.qbInv).slice(0, 40) + ".");
  if (String(b.date || "") !== d.date) out.push("The invoice date does not match the saved invoice. " + wait);
  const rate = +b.tax > 0 ? +b.tax : 0;
  if (!near(rate, d.rate, 0.0001)) out.push("The tax rate does not match the saved invoice. " + wait);
  const ls: any[] = Array.isArray(b.lines) ? b.lines : [];
  const dl = Array.isArray(d.lines) ? d.lines : [];
  if (ls.length !== dl.length) out.push("The saved invoice has " + ls.length + " lines, not " + dl.length + ". " + wait);
  else ls.forEach((l, i) => {
    const x = dl[i];
    if (String(l.desc || "") !== String(x.desc || "") || !near(l.qty, x.qty, 1e-6) || !near(l.price, x.rate, 1e-6)) {
      out.push("Line " + (i + 1) + " does not match the saved invoice. " + wait);
    } else if (l.qbItem && key(l.qbItem) !== key(x.item)) {
      out.push("Line " + (i + 1) + " has QuickBooks item " + String(l.qbItem).slice(0, 80) + " saved, not " + String(x.item).slice(0, 80) + ".");
    }
  });
  if (b.qbCust && key(b.qbCust) !== key(d.cust)) out.push("The saved invoice is for QuickBooks customer " + String(b.qbCust).slice(0, 80) + ", not " + String(d.cust).slice(0, 80) + ".");
  if (b.no && shortNo(b.no) !== d.no) out.push("The invoice number does not match the saved invoice. " + wait);
  if (ls.length === dl.length) {
    const sub = ls.reduce((a, l) => a + (+l.qty || 0) * (+l.price || 0), 0);
    const tax = rate ? Math.round(ls.filter(taxable).reduce((a, l) => a + (+l.qty || 0) * (+l.price || 0), 0) * rate) / 100 : 0;
    if (!near(r2(sub), d.sub, 0.01) || !near(r2(tax), d.tax, 0.01)) out.push("The amounts do not match the saved invoice. " + wait);
  }
  return [...new Set(out)];
}

/** Builds what QuickBooks gets. Ids were already confirmed by confirm(). */
export function build(d: DraftIn, as: DraftAs = "invoice") {
  const taxed = d.rate > 0;
  const Line = d.lines.map((l, i) => ({
    LineNum: i + 1,
    Description: l.desc,
    Amount: r2(l.amt),
    DetailType: "SalesItemLineDetail",
    SalesItemLineDetail: {
      ItemRef: { value: l.itemId, name: l.item },
      Qty: l.qty,
      UnitPrice: l.rate,
      TaxCodeRef: { value: taxed && l.tx ? "TAX" : "NON" },
    },
  }));
  const o: Record<string, unknown> = {
    CustomerRef: { value: d.custId, name: d.cust },
    TxnDate: d.date,
    PrivateNote: "From Dunham Field, invoice " + d.no + ". Made by the app as a draft for the office to check. Not sent.",
    PrintStatus: "NotSet",
    EmailStatus: "NotSet",
    Line,
  };
  if (as === "invoice") o.DueDate = d.due;
  else o.TxnStatus = "Pending";
  if (taxed) o.TxnTaxDetail = { TxnTaxCodeRef: { value: d.taxCodeId } };
  return o;
}

const sameName = (a: unknown, b: unknown) => key(a) === key(b);

/** Reads the customer, items and tax code back from QuickBooks by id. */
export async function confirm(d: DraftIn, io: Io): Promise<string[]> {
  const why: string[] = [];
  const c = await io.read("customer/" + d.custId);
  const cu = c.body && c.body.Customer;
  if (c.status !== 200 || !cu) why.push(d.cust + " is not in QuickBooks anymore.");
  else if (cu.Active === false) why.push(d.cust + " is inactive in QuickBooks.");
  else if (!sameName(cu.DisplayName, d.cust)) why.push("The QuickBooks customer is now called " + cu.DisplayName + ", not " + d.cust + ". Bring in QuickBooks lists again.");
  const ids = [...new Set(d.lines.map((l) => l.itemId))];
  for (const id of ids) {
    const want = d.lines.find((l) => l.itemId === id)!.item;
    const r = await io.read("item/" + id);
    const it = r.body && r.body.Item;
    if (r.status !== 200 || !it) why.push(want + " is not in QuickBooks anymore.");
    else if (it.Active === false) why.push(want + " is inactive in QuickBooks.");
    else if (!sameName(it.FullyQualifiedName || it.Name, want)) why.push("The QuickBooks item " + want + " is now called " + (it.FullyQualifiedName || it.Name) + ". Bring in QuickBooks lists again.");
    else if (it.Type === "Category") why.push(want + " is a category in QuickBooks, not an item.");
  }
  if (d.rate > 0) {
    const t = await io.read("taxcode/" + d.taxCodeId);
    const tc = t.body && t.body.TaxCode;
    if (t.status !== 200 || !tc) why.push("Tax code " + (d.taxCode || d.taxCodeId) + " is not in QuickBooks anymore.");
    else if (tc.Active === false) why.push("Tax code " + tc.Name + " is inactive in QuickBooks.");
  }
  return why;
}

/** QuickBooks' error, in words the office can act on. f is Fault.Error[0]; status is the HTTP status. */
export function plainFault(status: number, f?: { code?: unknown; Message?: unknown; Detail?: unknown } | null): string {
  const code = String(f?.code ?? "");
  const detail = String(f?.Detail || f?.Message || "").slice(0, 200);
  if (status === 401 || status === 403 || code === "100" || code === "3200" || code === "3100") return "The QuickBooks link needs to be connected again. Ask Daniel to connect it from the Books tab.";
  if (status === 429 || code === "3001" || code === "003001") return "QuickBooks is busy. Wait a minute, then try again. Use the original details.";
  if (status >= 500) return "QuickBooks is having trouble right now. Try again later. It will not make a second copy.";
  if (code === "610" || code === "2500" || code === "2020" || /invalid reference|object not found/i.test(detail)) return "Something on it is not in QuickBooks anymore: the customer, an item or the tax code. Bring in QuickBooks lists again, then check the invoice.";
  if (code === "6210" || /closed period|closing date/i.test(detail)) return "The invoice date is in a period that is closed in QuickBooks. Ask the office to check the closing date in QuickBooks.";
  if (code === "6140" || /duplicate document number/i.test(detail)) return "QuickBooks already has an invoice with that number. Check QuickBooks for it before trying again.";
  if (code === "6190" || /subscription/i.test(detail)) return "The QuickBooks subscription is not active, so QuickBooks will not take new invoices.";
  if (code === "5010" || /stale object/i.test(detail)) return "QuickBooks changed while this was being made. Try again.";
  return "QuickBooks would not take it" + (detail ? ": " + detail : ".");
}

/** A server or link problem, in plain words. */
export function plainThrow(e: unknown): string {
  const m = String((e as Error)?.message || e || "");
  if (m === "realm_changed") return "QuickBooks is now linked to a different company than when this started. Nothing was made. Ask Daniel.";
  if (m === "not_connected") return "QuickBooks is not linked. Ask Daniel to connect it from the Books tab.";
  if (/^refresh_failed|^qbo_401|^qbo_403/.test(m)) return "The QuickBooks link needs to be connected again. Ask Daniel to connect it from the Books tab.";
  if (/^push_/.test(m)) return "The app could not save its note of what went to QuickBooks. Nothing was made. Try again, or ask Daniel.";
  return "QuickBooks did not answer. Try again in a minute. It will not make a second copy.";
}

/** Practice run: checks invoices the way draft() would, reading QuickBooks only. Never writes anything. */
export async function dryRun(ds: DraftIn[], io: Pick<Io, "read"> & Partial<Pick<Io, "bill">>): Promise<{ bill: string; ok: boolean; why: string[] }[]> {
  const out: { bill: string; ok: boolean; why: string[] }[] = [];
  for (const d of (Array.isArray(ds) ? ds : []).slice(0, 20)) {
    const bill = d && typeof d.bill === "string" ? d.bill.slice(0, 64) : "";
    let why = check(d);
    if (!why.length && io.bill) {
      try { why = matchBill(d, await io.bill(d.bill)); } catch { why = matchBill(d, undefined); }
    }
    if (!why.length) {
      try { why = await confirm(d, io as Io); } catch (e) { why = [plainThrow(e)]; }
    }
    out.push({ bill, ok: !why.length, why });
  }
  return out;
}

const done = (row: PushRow, already: boolean): Out => ({
  status: 200,
  body: { ok: true, already, as: row.qbo_type, id: row.qbo_id, no: row.doc_no, total: row.total, env: row.env, at: row.at },
});

/** The whole "draft" action. */
export async function draft(d: DraftIn, io: Io): Promise<Out> {
  if (!draftsOn(io.switchOn, io.env)) return { status: 403, body: { error: "drafts_off", env: io.env } };
  const why = check(d);
  if (why.length) return { status: 400, body: { error: "check", why } };
  const as: DraftAs = io.as === "estimate" ? "estimate" : "invoice";

  // The approved invoice the app saved is the record. A phone that sends other numbers is turned back.
  if (io.bill) {
    let bad: string[];
    try { bad = matchBill(d, await io.bill(d.bill)); } catch { bad = matchBill(d, undefined); }
    if (bad.length) {
      const prior = await io.getPush(d.bill);
      if (prior && prior.state === "done") return done(prior, true);
      return { status: 400, body: { error: "check", why: bad } };
    }
  }

  // One QuickBooks record per app invoice. Claim it before calling QuickBooks.
  const payload = build(d, as);
  const bytes = new TextEncoder().encode(JSON.stringify([as, payload]));
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), b => b.toString(16).padStart(2, "0")).join("");
  let retrying = false;
  const unknown = (): Out => ({ status: 502, body: { error: "unknown", why: ["The result is unconfirmed. Check QuickBooks before changing this draft."] } });
  let attempt = 1;
  let requestId = io.newId();
  const fresh: PushRow = {
    bill_id: d.bill, env: io.env, realm: io.realm, state: "pending", request_id: requestId, payload_hash: hash, attempt,
    qbo_type: as, qbo_id: null, doc_no: null, total: null, pid: io.pid, at: new Date(io.now()).toISOString(), note: null,
  };
  if (await io.claimPush(fresh) === "taken") {
    const row = await io.getPush(d.bill);
    if (!row) return { status: 409, body: { error: "busy" } };
    if (row.state === "done") return done(row, true);
    if (row.state === "pending" && io.now() - Date.parse(row.at) < STALE_MS) return { status: 409, body: { error: "busy" } };
    retrying = row.state === "pending";
    if (retrying && (row.qbo_type !== as || row.payload_hash !== hash)) {
      return { status: 409, body: { error: "pending_changed", why: ["The previous request is still unconfirmed. Review the original type and amounts first."] } };
    }
    // A stale pending row may already have made the record: send the same request id, so QuickBooks
    // hands back the first answer instead of making a second record. A failed row gets a new one.
    attempt = row.attempt + 1;
    requestId = row.state === "pending" ? row.request_id : io.newId();
    const ok = await io.updatePush(d.bill, row.attempt, {
      state: "pending", attempt, request_id: requestId, payload_hash: hash, qbo_type: as, pid: io.pid, at: new Date(io.now()).toISOString(), note: null,
    });
    if (!ok) return { status: 409, body: { error: "busy" } };
  }

  const fail = async (status: number, body: Record<string, unknown>, note: string) => {
    if (retrying) return unknown();
    if (!await io.updatePush(d.bill, attempt, { state: "failed", note: note.slice(0, 300) })) return unknown();
    return { status, body };
  };

  let bad: string[];
  try { bad = await confirm(d, io); } catch (e) { return await fail(502, { error: "qbo", why: [plainThrow(e)] }, "confirm " + String((e as Error).message || e)); }
  if (bad.length) return await fail(400, { error: "check", why: bad }, bad.join(" | "));

  let r: { status: number; body: any };
  try { r = await io.post(as, requestId, payload); } catch (e) {
    // Unknown outcome: leave the row pending so a retry reuses the same request id.
    return unknown();
  }
  const rec = r.body && (as === "invoice" ? r.body.Invoice : r.body.Estimate);
  if (r.status !== 200 || !rec || !rec.Id) {
    const f = r.body && r.body.Fault && r.body.Fault.Error && r.body.Fault.Error[0];
    if (r.status !== 400 || !f?.code) return unknown();
    const msg = f ? String(f.code || "") + " " + String(f.Detail || f.Message || "") : "status " + r.status;
    return await fail(502, { error: "qbo", why: [plainFault(r.status, f)] }, msg);
  }
  const total = +rec.TotalAmt;
  if (rec.TotalAmt == null || !Number.isFinite(total)) return unknown();
  if (!await io.updatePush(d.bill, attempt, { state: "done", qbo_id: String(rec.Id), doc_no: rec.DocNumber ? String(rec.DocNumber) : null, total, note: null })) return unknown();
  const body: Record<string, unknown> = {
    ok: true, already: false, as, id: String(rec.Id), no: rec.DocNumber ? String(rec.DocNumber) : null, total, env: io.env,
    at: new Date(io.now()).toISOString(),
  };
  if (Math.abs(r2(total) - r2(d.total)) > 0.004) body.diff = r2(total - d.total);
  if (rec.EmailStatus === "EmailSent") body.warn = "QuickBooks says this was emailed. Check it in QuickBooks now.";
  return { status: 200, body };
}

/** Lets the app forget a draft, only once it is gone from QuickBooks (deleted, or voided). */
export async function forget(bill: string, io: Io): Promise<Out> {
  if (typeof bill !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(bill)) return { status: 400, body: { error: "check" } };
  const row = await io.getPush(bill);
  if (!row) return { status: 200, body: { ok: true, gone: true } };
  if (row.state === "pending") {
    // QuickBooks may have made it without the app hearing back. Trying the draft again finds out
    // (same request id, no second copy); forgetting now could lead to a second copy.
    return { status: 409, body: { error: "busy", why: ["The last try did not finish. Tap Put in QuickBooks again first. It will not make a second copy."] } };
  }
  if (row.state === "done" && !row.qbo_id) return { status: 409, body: { error: "unknown" } };
  if (row.qbo_id) {
    const r = await io.read((row.qbo_type === "estimate" ? "estimate/" : "invoice/") + row.qbo_id);
    const rec = r.body && (r.body.Invoice || r.body.Estimate);
    const voided = rec && /voided/i.test(String(rec.PrivateNote || "")) && Math.abs(+rec.TotalAmt || 0) < 0.005;
    if (r.status === 200 && (!rec || String(rec.Id) !== String(row.qbo_id))) return { status: 502, body: { error: "unknown" } };
    if (r.status === 200 && rec && !voided) {
      return { status: 409, body: { error: "still_there", no: row.doc_no, why: ["It is still in QuickBooks as #" + (row.doc_no || row.qbo_id) + ". Delete or void it there first."] } };
    }
    const code = String(r.body?.Fault?.Error?.[0]?.code ?? "");
    const gone = r.status === 404 || (r.status === 400 && code === "610");
    if (r.status !== 200 && !gone) return { status: 502, body: { error: "qbo", why: [plainFault(r.status, r.body?.Fault?.Error?.[0])] } };
  }
  await io.deletePush(bill, row);
  return { status: 200, body: { ok: true, gone: true } };
}
