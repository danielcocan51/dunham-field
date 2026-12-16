// Tests for _server/qbo/draft.ts with a fake QuickBooks and a fake qbo_push table. Made-up data only.
// Run: node --experimental-strip-types _server/test/draft-test.mjs
import { check, build, draft, forget, draftsOn, dryRun, plainFault, plainThrow, matchBill, shortNo } from "../qbo/draft.ts";

let pass = 0, fail = 0;
const ok = (c, name) => { if (c) pass++; else { fail++; console.log("FAIL", name); } };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), name + " (got " + JSON.stringify(a) + ")");

function fakeQbo() {
  const db = {
    customer: { "58": { Id: "58", DisplayName: "Sample Plaza LLC", Active: true }, "59": { Id: "59", DisplayName: "Old Customer", Active: false } },
    item: {
      "10": { Id: "10", Name: "Labor", FullyQualifiedName: "Service:Labor", Type: "Service", Active: true },
      "11": { Id: "11", Name: "Trip charge", FullyQualifiedName: "Trip charge", Type: "Service", Active: true },
      "12": { Id: "12", Name: "Parts", FullyQualifiedName: "Parts", Type: "NonInventory", Active: true },
      "13": { Id: "13", Name: "Flat rate visit", FullyQualifiedName: "Flat rate visit", Type: "Service", Active: true },
      "14": { Id: "14", Name: "Maint plan - Sample Plaza", FullyQualifiedName: "Maint plan - Sample Plaza", Type: "Service", Active: true },
      "15": { Id: "15", Name: "Service", FullyQualifiedName: "Service", Type: "Category", Active: true },
      "16": { Id: "16", Name: "Freon", FullyQualifiedName: "Freon", Type: "NonInventory", Active: false },
    },
    taxcode: { "7": { Id: "7", Name: "Los Angeles County", Active: true }, "8": { Id: "8", Name: "Old Tax", Active: false } },
    invoice: {}, estimate: {},
  };
  const reqs = {}; const posts = []; let next = 100; let docNo = 1040;
  let failNext = null; let taxExtra = 0; let emailed = false;
  const fault = (code, msg) => ({ status: 400, body: { Fault: { Error: [{ code, Message: msg, Detail: msg }] } } });
  const q = {
    db, posts,
    set: (o) => { if ("failNext" in o) failNext = o.failNext; if ("taxExtra" in o) taxExtra = o.taxExtra; if ("emailed" in o) emailed = o.emailed; },
    read: async (path) => {
      const [k, id] = path.split("/");
      const rec = db[k] && db[k][id];
      if (!rec) return fault("610", "Object Not Found");
      const name = { customer: "Customer", item: "Item", taxcode: "TaxCode", invoice: "Invoice", estimate: "Estimate" }[k];
      return { status: 200, body: { [name]: rec } };
    },
    post: async (path, requestId, body) => {
      posts.push({ path, requestId, body });
      if (reqs[requestId]) return reqs[requestId].res;
      if (failNext === "fault") { failNext = null; const res = fault("6000", "A business validation error has occurred"); reqs[requestId] = { res }; return res; }
      const lines = body.Line.reduce((a, l) => a + l.Amount, 0);
      const taxable = body.Line.filter((l) => l.SalesItemLineDetail.TaxCodeRef.value === "TAX").reduce((a, l) => a + l.Amount, 0);
      const tax = body.TxnTaxDetail ? Math.round(taxable * 9.5) / 100 + taxExtra : 0;
      const id = String(next++);
      const rec = { ...body, Id: id, DocNumber: String(docNo++), TotalAmt: Math.round((lines + tax) * 100) / 100, EmailStatus: emailed ? "EmailSent" : body.EmailStatus };
      db[path][id] = rec;
      const res = { status: 200, body: { [path === "invoice" ? "Invoice" : "Estimate"]: rec } };
      reqs[requestId] = { res };
      if (failNext === "lost") { failNext = null; throw new Error("network"); }
      return res;
    },
  };
  return q;
}

function fakeIo(qb, o = {}) {
  const rows = {}; let t = Date.parse("2026-12-15T12:00:00Z"); let n = 0;
  const io = {
    env: o.env || "sandbox", realm: "r1", switchOn: o.switchOn ?? "sandbox", as: o.as || "invoice", pid: "sarah",
    now: () => t, newId: () => "req-" + (++n),
    read: qb.read, post: qb.post,
    getPush: async (b) => rows[b] ? { ...rows[b] } : null,
    claimPush: async (r) => { if (rows[r.bill_id]) return "taken"; rows[r.bill_id] = { ...r }; return "ok"; },
    updatePush: async (b, attempt, p) => { if (!rows[b] || rows[b].attempt !== attempt) return false; Object.assign(rows[b], p); return true; },
    deletePush: async (b) => { delete rows[b]; },
  };
  return { io, rows, tick: (ms) => { t += ms; } };
}

// A made-up hourly invoice: 2.5 h labor, trip charge, a taxable part. 9.5% tax.
const hourly = () => ({
  bill: "b-1001", no: "1001-A", date: "2026-12-10", due: "2027-01-09", cust: "Sample Plaza LLC", custId: "58",
  taxCode: "Los Angeles County", taxCodeId: "7", rate: 9.5,
  lines: [
    { item: "Service:Labor", itemId: "10", desc: "Labor 2.5 h: replaced capacitor on RTU-3", qty: 2.5, rate: 135, amt: 337.5, tx: false },
    { item: "Trip charge", itemId: "11", desc: "Trip charge", qty: 1, rate: 85, amt: 85, tx: false },
    { item: "Parts", itemId: "12", desc: "Capacitor 45/5 MFD", qty: 1, rate: 42.4, amt: 42.4, tx: true },
  ],
  sub: 464.9, tax: 4.03, total: 468.93,
});
const flat = () => ({
  bill: "b-1002", no: "1002", date: "2026-12-11", due: "2027-01-10", cust: "Sample Plaza LLC", custId: "58", rate: 0,
  lines: [{ item: "Flat rate visit", itemId: "13", desc: "Flat rate: no cool call", qty: 1, rate: 249, amt: 249, tx: false }],
  sub: 249, tax: 0, total: 249,
});
// Service agreement: covered visit at $0, a monthly plan line, extra work billed, and a credit line.
const agreement = () => ({
  bill: "b-1003", no: "1003", date: "2026-12-12", due: "2027-01-11", cust: "Sample Plaza LLC", custId: "58", rate: 0,
  lines: [
    { item: "Maint plan - Sample Plaza", itemId: "14", desc: "Service agreement, December", qty: 1, rate: 600, amt: 600, tx: false },
    { item: "Trip charge", itemId: "11", desc: "Trip charge (covered by agreement)", qty: 1, rate: 0, amt: 0, tx: false },
    { item: "Service:Labor", itemId: "10", desc: "Labor 1.25 h outside the agreement", qty: 1.25, rate: 135, amt: 168.75, tx: false },
    { item: "Parts", itemId: "12", desc: "Credit for filter overcharge", qty: 1, rate: -20, amt: -20, tx: false },
  ],
  sub: 748.75, tax: 0, total: 748.75,
});

// ---- switch ----
ok(!draftsOn("", "sandbox") && !draftsOn("off", "production") && !draftsOn("sandbox", "production") && draftsOn("production", "production") && draftsOn(" Sandbox ", "sandbox"), "switch only on when it names the linked environment");
{
  const qb = fakeQbo();
  for (const sw of ["", "off", "on", "yes", "production"]) {
    const { io, rows } = fakeIo(qb, { switchOn: sw });
    const r = await draft(hourly(), io);
    eq([r.status, r.body.error], [403, "drafts_off"], "switch '" + sw + "' on sandbox is off");
    ok(!Object.keys(rows).length, "no row when off (" + sw + ")");
  }
  ok(qb.posts.length === 0, "nothing posted while off");
}

// ---- check ----
eq(check(hourly()), [], "hourly invoice passes");
eq(check(flat()), [], "flat rate passes");
eq(check(agreement()), [], "agreement with $0 and credit lines passes");
{
  const d = hourly(); d.lines[0].amt = 300; ok(check(d).some((x) => /2.5 x 135 is not 300/.test(x)), "line math caught");
  const e = hourly(); e.sub = 400; ok(check(e).some((x) => /add up to 464.90/.test(x)), "subtotal mismatch caught");
  const f = hourly(); f.date = "2026-02-30"; ok(check(f).some((x) => /invoice date/.test(x)), "Feb 30 caught");
  const g = hourly(); g.due = "2026-12-01"; ok(check(g).some((x) => /before the invoice date/.test(x)), "due before date caught");
  const h = hourly(); h.taxCodeId = ""; ok(check(h).includes("No tax code picked for this site."), "tax without code caught");
  const i = hourly(); i.custId = ""; ok(check(i).some((x) => /customer has no QuickBooks id/.test(x)), "customer id missing caught");
  const k = hourly(); k.lines[1].itemId = "x1"; ok(check(k).some((x) => /Trip charge has no QuickBooks id/.test(x)), "item id missing caught");
  const l = hourly(); l.lines = Array.from({ length: 251 }, () => ({ ...hourly().lines[1] })); ok(check(l).some((x) => /250 lines/.test(x)), "line cap");
  const m = flat(); m.lines[0].rate = 0; m.lines[0].amt = 0; m.sub = 0; m.total = 0; ok(check(m).some((x) => /total is zero/.test(x)), "zero total caught");
  const n = hourly(); n.lines[0].qty = NaN; ok(check(n).some((x) => /not a number/.test(x)), "NaN caught");
  const o = hourly(); o.bill = "../x"; ok(check(o).some((x) => /invoice id/.test(x)), "bad bill id caught");
  ok(check(null).length === 1, "null body");
}

// ---- build ----
{
  const b = build(hourly());
  eq([b.EmailStatus, b.PrintStatus, b.DueDate, b.TxnDate, b.CustomerRef.value], ["NotSet", "NotSet", "2027-01-09", "2026-12-10", "58"], "invoice header");
  ok(!("BillEmail" in b) && !("DocNumber" in b), "no email address and no invoice number sent");
  eq(b.Line.map((l) => l.SalesItemLineDetail.TaxCodeRef.value), ["NON", "NON", "TAX"], "tax per line");
  eq(b.TxnTaxDetail, { TxnTaxCodeRef: { value: "7" } }, "site tax code");
  ok(/From Dunham Field, invoice 1001-A/.test(b.PrivateNote) && /Not sent/.test(b.PrivateNote), "note to the office");
  const f = build(flat());
  ok(!("TxnTaxDetail" in f) && f.Line[0].SalesItemLineDetail.TaxCodeRef.value === "NON", "no tax when rate 0");
  const e = build(hourly(), "estimate");
  ok(e.TxnStatus === "Pending" && !("DueDate" in e), "estimate shape");
}

// ---- happy path, hourly ----
{
  const qb = fakeQbo(); const { io, rows } = fakeIo(qb);
  const r = await draft(hourly(), io);
  eq([r.status, r.body.ok, r.body.already, r.body.as, r.body.no, r.body.total], [200, true, false, "invoice", "1040", 468.93], "hourly drafted");
  ok(!("diff" in r.body) && !("warn" in r.body), "totals match, not emailed");
  eq([rows["b-1001"].state, rows["b-1001"].qbo_id, rows["b-1001"].doc_no], ["done", "100", "1040"], "push row done");
  eq(qb.posts.map((p) => p.path), ["invoice"], "one post, to invoice only");
  const again = await draft(hourly(), io);
  eq([again.status, again.body.already, again.body.no], [200, true, "1040"], "second tap gives the same invoice");
  eq(qb.posts.length, 1, "no second invoice");
  ok(Object.keys(qb.db.invoice).length === 1, "one invoice in QuickBooks");
}

// ---- flat rate and agreement ----
{
  const qb = fakeQbo(); const { io } = fakeIo(qb);
  const a = await draft(flat(), io); eq([a.status, a.body.total], [200, 249], "flat rate drafted");
  const b = await draft(agreement(), io); eq([b.status, b.body.total], [200, 748.75], "agreement drafted");
  const inv = qb.db.invoice[b.body.id];
  eq(inv.Line.map((l) => l.Amount), [600, 0, 168.75, -20], "agreement lines kept, $0 and credit included");
}

// ---- two taps at once ----
{
  const qb = fakeQbo(); const { io, rows } = fakeIo(qb);
  rows["b-1001"] = { bill_id: "b-1001", env: "sandbox", realm: "r1", state: "pending", request_id: "req-x", attempt: 1, at: "2026-12-15T11:59:30Z", pid: "mark" };
  const r = await draft(hourly(), io);
  eq([r.status, r.body.error], [409, "busy"], "other person mid-way: busy");
  eq(qb.posts.length, 0, "busy posts nothing");
}

// ---- lost answer: QuickBooks made it, the app never heard back ----
{
  const qb = fakeQbo(); const { io, rows, tick } = fakeIo(qb);
  qb.set({ failNext: "lost" });
  const r = await draft(hourly(), io);
  eq([r.status, r.body.error], [502, "unknown"], "lost answer reported");
  eq(rows["b-1001"].state, "pending", "row left pending");
  const soon = await draft(hourly(), io); eq(soon.body.error, "busy", "retry too soon is busy");
  tick(3 * 60000);
  const later = await draft(hourly(), io);
  eq([later.status, later.body.no], [200, "1040"], "retry after 2 min returns the first invoice");
  eq(qb.posts.map((p) => p.requestId), ["req-1", "req-1"], "same request id reused");
  ok(Object.keys(qb.db.invoice).length === 1, "still one invoice in QuickBooks");
}

// ---- QuickBooks says no, then yes ----
{
  const qb = fakeQbo(); const { io, rows } = fakeIo(qb);
  qb.set({ failNext: "fault" });
  const r = await draft(hourly(), io);
  ok(r.status === 502 && r.body.why[0] === "QuickBooks would not take it: A business validation error has occurred", "fault shown");
  eq(rows["b-1001"].state, "failed", "row failed");
  const r2 = await draft(hourly(), io);
  eq([r2.status, r2.body.no], [200, "1040"], "retry after a no works");
  ok(qb.posts[0].requestId !== qb.posts[1].requestId, "new request id after a no");
}

// ---- QuickBooks lists changed since they were brought in ----
{
  const cases = [
    ["inactive customer", (d) => { d.custId = "59"; d.cust = "Old Customer"; }, /inactive in QuickBooks/],
    ["renamed customer", (d) => { d.cust = "Sample Plaza"; }, /now called Sample Plaza LLC/],
    ["deleted item", (d) => { d.lines[2].itemId = "99"; }, /Parts is not in QuickBooks anymore/],
    ["inactive item", (d) => { d.lines[2].itemId = "16"; d.lines[2].item = "Freon"; }, /Freon is inactive/],
    ["category item", (d) => { d.lines[0].itemId = "15"; d.lines[0].item = "Service"; }, /category in QuickBooks/],
    ["inactive tax code", (d) => { d.taxCodeId = "8"; }, /Old Tax is inactive/],
    ["missing tax code", (d) => { d.taxCodeId = "77"; }, /Tax code Los Angeles County is not in QuickBooks/],
  ];
  for (const [name, f, re] of cases) {
    const qb = fakeQbo(); const { io, rows } = fakeIo(qb); const d = hourly(); f(d);
    const r = await draft(d, io);
    ok(r.status === 400 && r.body.why.some((x) => re.test(x)), name + " refused");
    ok(qb.posts.length === 0 && rows["b-1001"].state === "failed", name + ": nothing posted, row failed");
    const r2 = await draft(hourly(), io);
    ok(r2.status === 200, name + ": works once fixed");
  }
  const qb = fakeQbo(); const { io } = fakeIo(qb); const d = hourly(); d.lines[0].item = "service : labor";
  ok((await draft(d, io)).status === 400, "near-miss name refused");
  const d2 = hourly(); d2.lines[0].item = "  SERVICE:LABOR ";
  ok((await draft(d2, fakeIo(fakeQbo()).io)).status === 200, "case and spaces ignored");
}

// ---- QuickBooks works out a different tax, or says it was emailed ----
{
  const qb = fakeQbo(); const { io } = fakeIo(qb); qb.set({ taxExtra: 0.37 });
  const r = await draft(hourly(), io); eq([r.status, r.body.diff], [200, 0.37], "total difference reported");
  const qb2 = fakeQbo(); const x = fakeIo(qb2); qb2.set({ emailed: true });
  const r2 = await draft(hourly(), x.io); ok(r2.status === 200 && /emailed/.test(r2.body.warn), "emailed warning");
}

// ---- estimate mode ----
{
  const qb = fakeQbo(); const { io, rows } = fakeIo(qb, { as: "estimate" });
  const r = await draft(hourly(), io);
  eq([r.status, r.body.as], [200, "estimate"], "estimate drafted");
  ok(qb.posts[0].path === "estimate" && qb.posts[0].body.TxnStatus === "Pending", "estimate posted as pending");
  ok(rows["b-1001"].qbo_type === "estimate", "row says estimate");
}

// ---- production uses the same rules ----
{
  const qb = fakeQbo(); const { io } = fakeIo(qb, { env: "production", switchOn: "production" });
  ok((await draft(hourly(), io)).status === 200, "production works only with QBO_DRAFTS=production");
}

// ---- forget ----
{
  const qb = fakeQbo(); const { io, rows, tick } = fakeIo(qb);
  const r = await draft(hourly(), io);
  const f1 = await forget("b-1001", io);
  ok(f1.status === 409 && f1.body.error === "still_there" && /#1040/.test(f1.body.why[0]), "can't forget while it is in QuickBooks");
  qb.db.invoice[r.body.id] = { ...qb.db.invoice[r.body.id], TotalAmt: 0, PrivateNote: "Voided" };
  ok((await forget("b-1001", io)).status === 200 && !rows["b-1001"], "voided: forgotten");
  const r2 = await draft(hourly(), io); ok(r2.status === 200 && r2.body.no === "1041", "can draft again after forget");
  delete qb.db.invoice[r2.body.id];
  ok((await forget("b-1001", io)).status === 200 && !rows["b-1001"], "deleted: forgotten");
  ok((await forget("b-none", io)).body.gone === true, "nothing to forget is fine");
  qb.set({ failNext: "lost" }); await draft(hourly(), io);
  const f3 = await forget("b-1001", io); ok(f3.status === 409, "pending can't be forgotten");
  tick(3 * 60000); const f4 = await forget("b-1001", io); ok(f4.status === 409, "stale pending still can't be forgotten");
  ok((await forget("../x", io)).status === 400, "bad id");
}

// ---- plain words for QuickBooks errors ----
{
  ok(/connected again/.test(plainFault(401, null)), "401 asks to reconnect");
  ok(/busy/.test(plainFault(429, null)), "429 says busy");
  ok(/trouble/.test(plainFault(503, null)), "503 says trouble");
  ok(/not in QuickBooks anymore/.test(plainFault(400, { code: "2500", Detail: "Invalid Reference Id" })), "bad reference");
  ok(/closed/.test(plainFault(400, { code: "6210", Detail: "The account period has closed." })), "closed period");
  ok(/already has an invoice/.test(plainFault(400, { code: "6140", Detail: "Duplicate Document Number Error" })), "duplicate number");
  ok(/would not take it: Amount is required/.test(plainFault(400, { code: "6000", Detail: "Amount is required" })), "other fault keeps detail");
  ok(/different company/.test(plainThrow(new Error("realm_changed"))), "realm changed");
  ok(/connected again/.test(plainThrow(new Error("refresh_failed_400"))), "refresh failed");
  ok(/did not answer/.test(plainThrow(new Error("socket hang up"))), "unknown error");
  const qb = fakeQbo(); const { io } = fakeIo(qb); qb.set({ failNext: "fault" });
  const r = await draft(hourly(), io); ok(r.status === 502 && /^QuickBooks would not take it: /.test(r.body.why[0]), "fault reaches the office in words");
  const bad = { ...io, read: async () => { throw new Error("refresh_failed_400"); } };
  const r2 = await draft({ ...hourly(), bill: "b-2002" }, bad); ok(r2.status === 502 && /connected again/.test(r2.body.why[0]), "link problem in words");
}

// ---- practice run reads only ----
{
  const qb = fakeQbo(); const { io, rows } = fakeIo(qb);
  const inactive = hourly(); inactive.bill = "b-3"; inactive.lines = inactive.lines.map((l) => ({ ...l })); inactive.lines[0].itemId = "16"; inactive.lines[0].item = "Freon";
  const broken = { ...hourly(), bill: "b-4", total: 1 };
  const out = await dryRun([hourly(), inactive, broken], io);
  eq(out.map((x) => [x.bill, x.ok]), [["b-1001", true], ["b-3", false], ["b-4", false]], "practice run results");
  ok(/inactive/.test(out[1].why.join(" ")), "practice run names the inactive item");
  ok(qb.posts.length === 0 && Object.keys(rows).length === 0, "practice run made nothing and saved nothing");
  const many = Array.from({ length: 30 }, (_, i) => ({ ...hourly(), bill: "b-m" + i }));
  ok((await dryRun(many, io)).length === 20, "practice run caps at 20");
  ok((await dryRun(null, io)).length === 0, "practice run with nothing");
  const down = await dryRun([hourly()], { read: async () => { throw new Error("socket"); } });
  ok(!down[0].ok && /did not answer/.test(down[0].why[0]), "practice run when QuickBooks is down");
}

{
  const qb = fakeQbo(); const { io, rows, tick } = fakeIo(qb);
  qb.set({ failNext: "lost" }); await draft(hourly(), io); tick(180000);
  eq((await draft(hourly(), { ...io, as: "estimate" })).status, 409, "cannot change type while pending");
  const changed = hourly(); changed.lines[0].desc = "Changed scope";
  eq((await draft(changed, io)).status, 409, "cannot change payload while pending");
  eq(qb.posts.length, 1, "changed retries never post");
  await draft(hourly(), { ...io, read: async () => { throw new Error("offline"); } });
  eq(rows["b-1001"].state, "pending", "retry lookup failure preserves request");
}
{
  const { io, rows } = fakeIo(fakeQbo());
  await draft(hourly(), { ...io, post: async () => ({status:503, body:{}}) });
  eq(rows["b-1001"].state, "pending", "gateway failure remains unconfirmed");
}
{
  const { io } = fakeIo(fakeQbo());
  const r = await draft(hourly(), { ...io, updatePush: async () => false });
  eq(r.body.error, "unknown", "absent completion acknowledgment is not success");
}

// ---- the app's saved invoice is the record ----
// A verified app invoice that says the same thing as the draft the phone sends.
const appBill = (d) => ({ id: d.bill, data: {
  id: d.bill, status: "unsent", date: d.date, tax: d.rate, no: d.no, qbCust: d.cust,
  lines: d.lines.map((x) => ({ desc: x.desc, qty: x.qty, price: x.rate, cost: 0, qbItem: x.item, part: x.tx })),
} });
{
  eq(shortNo("12/14/2026 A"), "121426A", "invoice number rule like the app");
  for (const f of [hourly, flat, agreement]) eq(matchBill(f(), appBill(f())), [], f.name + " matches its saved invoice");
  ok(/Could not read/.test(matchBill(hourly(), undefined)[0]), "unreadable record stops it");
  ok(/gone/.test(matchBill(hourly(), null)[0]), "missing record stops it");
  const mk = (fn) => { const b = appBill(hourly()); fn(b.data); return matchBill(hourly(), b).join(" | "); };
  ok(/not verified/.test(mk((b) => { b.status = "draft"; })), "unverified invoice stops it");
  ok(/already has QuickBooks number/.test(mk((b) => { b.qbInv = "1040"; })), "invoice already in QuickBooks stops it");
  ok(/date does not match/.test(mk((b) => { b.date = "2026-12-09"; })), "date change caught");
  ok(/tax rate/.test(mk((b) => { b.tax = 10; })), "tax rate change caught");
  ok(/3 lines, not|has 4 lines/.test(mk((b) => { b.lines.push({ desc: "Extra", qty: 1, price: 5 }); })), "added line caught");
  ok(/Line 1 does not match/.test(mk((b) => { b.lines[0].qty = 3; })), "quantity change caught");
  ok(/Line 3 does not match/.test(mk((b) => { b.lines[2].price = 50; })), "price change caught");
  ok(/Line 2 does not match/.test(mk((b) => { b.lines[1].desc = "Trip charge, 2 trips"; })), "description change caught");
  eq(mk((b) => { b.lines[2].qbItem = " parts "; }), "", "same item passes, case and spaces aside");
  ok(/QuickBooks item Freon saved/.test(mk((b) => { b.lines[2].qbItem = "Freon"; })), "other item caught");
  ok(/customer Other Co/.test(mk((b) => { b.qbCust = "Other Co"; })), "other customer caught");
  eq(mk((b) => { b.qbCust = "  sample plaza llc "; }), "", "customer match ignores case and spaces");
  ok(/invoice number/.test(mk((b) => { b.no = "1001-B"; })), "number change caught");
  ok(/amounts do not match/.test(mk((b) => { b.lines[2].proj = true; })), "tax rule difference caught");
  eq(mk((b) => { b.lines.forEach((l) => { l.qty = String(l.qty); l.price = String(l.price); }); }), "", "numbers saved as text still match");
}
{
  // draft() turns a phone with other numbers back before it claims or posts anything.
  const qb = fakeQbo();
  const saved = appBill(hourly()); saved.data.lines[0].qty = 3;
  const { io, rows } = fakeIo(qb, { switchOn: "sandbox" });
  const r = await draft(hourly(), { ...io, bill: async () => saved });
  eq([r.status, r.body.error], [400, "check"], "changed invoice refused");
  ok(r.body.why.some((x) => /Line 1/.test(x)), "says which line");
  ok(!Object.keys(rows).length && qb.posts.length === 0, "no row and nothing posted");
  const r2 = await draft(hourly(), { ...io, bill: async () => undefined });
  ok(r2.status === 400 && /Could not read/.test(r2.body.why[0]) && qb.posts.length === 0, "unreadable record: nothing posted");
  const r3 = await draft(hourly(), { ...io, bill: async () => { throw new Error("db"); } });
  ok(r3.status === 400 && qb.posts.length === 0, "record read error: nothing posted");
}
{
  // A matching saved invoice goes through; a repeat after the app saved the QuickBooks number gets the first answer back.
  const qb = fakeQbo();
  const saved = appBill(hourly());
  const { io } = fakeIo(qb, { switchOn: "sandbox" });
  const r = await draft(hourly(), { ...io, bill: async () => saved });
  ok(r.status === 200 && r.body.ok && !r.body.already, "matching invoice drafts");
  saved.data.qbInv = r.body.no;
  const again = await draft(hourly(), { ...io, bill: async () => saved });
  ok(again.status === 200 && again.body.already && again.body.id === r.body.id && qb.posts.length === 1, "repeat after save gets the same record");
}
{
  // Practice run uses the saved invoice too.
  const qb = fakeQbo();
  const saved = appBill(hourly()); saved.data.tax = 8;
  const out = await dryRun([hourly(), flat()], { read: qb.read, bill: async (id) => id === "b-1001" ? saved : appBill(flat()) });
  ok(!out[0].ok && out[0].why.some((x) => /tax rate/.test(x)) && out[1].ok, "practice run checks the saved invoice");
}
console.log(`draft-test: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
