// Dunham Field customer emails: the rules, kept apart from Supabase and the email service so they can be tested.
// Every email passes all of these before it goes:
//   1. The company switch is on (settings row "emails", on: true).
//   2. That kind of email is on (k.done, k.visit, k.invoice, k.reminder, k.quote).
//   3. That customer is switched on (locs[siteId] === true). Customers start off.
//   4. The address comes from the customer's own record on the server, never from the phone.
//   5. Under the daily limit, and never twice for the same job or visit.
import { invFacts, quoteFacts } from "./money.mjs";
const DAY_MS = 864e5;
// A send still marked "sending" after this long never told us how it went.
export const STALL_MS = 15 * 60000;
// The same email again within this long counts as a double tap, not a second email.
export const REPEAT_MS = 2 * 60000;
export const STALL_WHY = "Delivery not confirmed. Check the email service log before sending again.";
export const KINDS = ["done", "visit", "invoice", "reminder", "quote"];
export const MANUAL = ["invoice", "reminder", "quote"];

export function cfgOf(data) {
  const d = data && typeof data === "object" ? data : {};
  const k = {};
  KINDS.forEach((x) => (k[x] = !!(d.k && d.k[x] === true)));
  const locs = Object.create(null);
  if (d.locs && typeof d.locs === "object") for (const id in d.locs) if (d.locs[id] === true) locs[id] = true;
  const okMail = (s) => (typeof s === "string" && /^[^\s@<>,;]+@[^\s@<>,;]+\.[a-z]{2,}$/i.test(s.trim()) ? s.trim().toLowerCase() : "");
  return {
    on: d.on === true,
    k,
    locs,
    replyTo: okMail(d.replyTo) || "mark@dunhamhvac.com",
    copy: okMail(d.copy),
    max: Math.max(1, Math.min(500, Math.round(+d.max || 100))),
  };
}
export function allowed(cfg, kind, locId) {
  if (!cfg.on) return "Customer emails are switched off";
  if (!cfg.k[kind]) return "This kind of email is switched off";
  if (!locId || !cfg.locs[locId]) return "Emails are off for this customer";
  return "";
}
// Calendar day in Los Angeles, as YYYY-MM-DD, and the hour there.
export function laDay(now, plusDays = 0) {
  const d = new Date(now.getTime() + plusDays * DAY_MS);
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
export function laHour(now) {
  return +new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", hourCycle: "h23" }).format(now);
}

// One email: check the cap, send, and write what happened on the log row.
async function deliver({ db, send, cfg, row, to, mail, now }) {
  const sentToday = await db.sentSince(new Date(now.getTime() - DAY_MS).toISOString());
  if (sentToday >= cfg.max) {
    await db.update(row.id, { status: "queued", why: "Daily limit reached, will try later" });
    return "held";
  }
  // Only the worker that reserved this queued row can call the provider.
  const tries = row.tries || 0;
  if (!await db.claim(row.id, tries, to, mail.subject, now.toISOString())) return "held";
  try {
    const id = await send({ to, replyTo: cfg.replyTo, bcc: cfg.copy, subject: mail.subject, text: mail.text, html: mail.html });
    if (!id) throw new Error("Unconfirmed delivery");
    await db.update(row.id, { status: "sent", sent_at: now.toISOString(), why: "Email service id " + id, tries: tries + 1 }, "sending");
    return "sent";
  } catch (e) {
    // A lost response may follow provider acceptance. Require reconciliation before a resend.
    await db.update(row.id, { status: "failed", why: "Unconfirmed. Check delivery before retrying.", tries: tries + 1 }, "sending");
    return "error";
  }
}

// A send that stopped halfway (the server stopped or lost its answer) stays "sending". Mark it failed so the office sees it.
// It is never sent again by itself: the email service may already have sent it.
export async function catchStalled({ db, now = new Date() }) {
  const rows = await db.stalled(new Date(now.getTime() - STALL_MS).toISOString());
  let n = 0;
  for (const row of rows) {
    try { await db.update(row.id, { status: "failed", why: STALL_WHY }, "sending"); n++; } catch { /* changed meanwhile */ }
  }
  return n;
}

// Work finished and visit reminders sit on the log as "queued" until this runs (every few minutes on the server).
export async function runQueue({ db, send, T, cfg, now = new Date() }) {
  const out = { sent: 0, skipped: 0, waiting: 0, errors: 0 };
  const rows = await db.queued();
  for (const row of rows) {
    const old = now.getTime() - Date.parse(row.created_at) > 3 * DAY_MS;
    const skip = async (why) => { await db.update(row.id, { status: "skipped", why }); out.skipped++; };
    try {
      if (row.kind === "done") {
        const works = await db.worksForRef(row.ref);
        if (!works.length) { await skip("Job was removed"); continue; }
        if (!row.loc || works.some(w => w.loc !== row.loc || w.splitFrom)) { await skip("Review job grouping or site"); continue; }
        const locId = row.loc, loc = await db.loc(locId);
        const no = allowed(cfg, "done", locId);
        if (no) { await skip(no); continue; }
        if (works.some((w) => w.status !== "done")) {
          if (old) await skip("Crew never finished every part of the job");
          else { await db.update(row.id, { why: "Waiting for the whole crew to finish" }); out.waiting++; }
          continue;
        }
        const why = T.doneSkip(works, loc);
        if (why) { await skip(why); continue; }
        const to = T.recipient("done", loc, await db.billing(locId));
        if (!to) { await skip("No email on file for this customer"); continue; }
        const ids = [...new Set(works.flatMap((w) => w.units || []))];
        const units = await db.units(ids);
        if (units.length !== ids.length || units.some(u => u.loc !== locId)) { await skip("Review equipment at this site"); continue; }
        const f = T.doneFacts(works, loc, units, await db.people());
        const r = await deliver({ db, send, cfg, row, to, mail: T.render("done", f), now });
        r === "sent" ? out.sent++ : r === "error" ? out.errors++ : out.waiting++;
      } else if (row.kind === "visit") {
        const [id, date] = String(row.ref).split(":");
        const w = (await db.worksForRef(id)).find(w => w.id === id && w.loc === row.loc && !w.walk && !w.splitFrom);
        if (!w || w.status === "done" || w.date !== date) { await skip("Visit was moved, finished or removed"); continue; }
        if (date !== laDay(now, 1)) { await skip("Too late for a reminder"); continue; }
        const no = allowed(cfg, "visit", w.loc);
        if (no) { await skip(no); continue; }
        const loc = await db.loc(w.loc);
        if (!loc || loc.archived) { await skip("Customer is archived"); continue; }
        const to = T.recipient("visit", loc, await db.billing(w.loc));
        if (!to) { await skip("No email on file for this customer"); continue; }
        const r = await deliver({ db, send, cfg, row, to, mail: T.render("visit", T.visitFacts(w, loc, await db.people())), now });
        r === "sent" ? out.sent++ : r === "error" ? out.errors++ : out.waiting++;
      } else await skip("Not an automatic email");
    } catch (e) {
      out.errors++;
      await db.update(row.id, { why: "Queue check failed", tries: (row.tries || 0) + 1 }).catch(() => {});
    }
  }
  return out;
}

// From 3 PM in Los Angeles, line up reminders for tomorrow's visits (once each).
export async function queueVisits({ db, cfg, now = new Date() }) {
  if (!cfg.on || !cfg.k.visit || laHour(now) < 15) return 0;
  const date = laDay(now, 1);
  const ws = (await db.worksOn(date)).filter((w) => w.status !== "done" && w.loc && !w.walk && cfg.locs[w.loc]);
  let n = 0;
  for (const w of ws) if (await db.enqueue({ kind: "visit", ref: w.id + ":" + date, loc: w.loc })) n++;
  return n;
}

// Office taps Email invoice, Remind or Email quote. The server builds the words and amounts from the saved invoice or
// quote and picks the address itself. What the phone showed only has to agree with it, or nothing is sent.
// req is one id per tap, so a repeat of the same tap gets the first answer back instead of a second email.
const answer = (r) => r.status === "sent" ? { ok: true, to: r.to_addr || "", already: true }
  : r.status === "failed" ? { error: "send_failed", why: r.why || "" }
  : r.status === "skipped" ? { error: "skipped", why: r.why || "" }
  : { error: "busy", why: "This email is still on its way. Check the email log in a minute." };
const okReq = (s) => typeof s === "string" && /^[\w-]{8,64}$/.test(s);

export async function sendManual({ db, send, T, cfg, kind, id, facts, req, by, now = new Date() }) {
  if (!MANUAL.includes(kind)) return { error: "kind" };
  const r0 = okReq(req) ? req : "";
  if (r0) { const seen = await db.byReq(kind, r0); if (seen) return answer(seen); }
  const rec = kind === "quote" ? await db.quote(id) : await db.bill(id);
  if (!rec || !rec.loc) return { error: "not_found" };
  const no = allowed(cfg, kind, rec.loc);
  if (no) return { error: "off", why: no };
  const loc = await db.loc(rec.loc);
  if (!loc || loc.archived) return { error: "not_found" };
  if (kind !== "quote" && rec.status !== "verified") return { error: "unverified" };
  const to = T.recipient(kind, loc, await db.billing(rec.loc));
  if (!to) return { error: "no_email" };
  const rep = kind !== "quote" && !rec.no && rec.rep ? await db.report(rec.rep) : null;
  const f = kind === "quote" ? quoteFacts(rec, loc) : invFacts(rec, loc, rep, kind);
  const p = facts && typeof facts === "object" ? facts : {};
  for (const k of ["total", "balance"]) {
    if (p[k] != null && f[k] != null && String(p[k]) !== f[k]) {
      return { error: "changed", why: "The saved " + (kind === "quote" ? "quote" : "invoice") + " shows " + k + " " + f[k] + ", not " + String(p[k]).slice(0, 20) + ". A change on this phone may not have saved yet." };
    }
  }
  const day = laDay(now);
  if (await db.recentSends(kind, id + ":", new Date(now.getTime() - REPEAT_MS).toISOString()) > 0) {
    return { error: "just_sent", why: "This was emailed in the last 2 minutes. Check the email log before sending again." };
  }
  const n = await db.countRef(kind, id + ":" + day + ":");
  if (n >= 3) return { error: "too_many", why: "Already emailed 3 times today" };
  const mail = T.render(kind, {
    name: loc.contact || "", site: loc.name || "",
    no: String(f.no || "").slice(0, 30), total: String(f.total || "").slice(0, 20), balance: String(f.balance || "").slice(0, 20),
    due: String(f.due || "").slice(0, 20), body: String(f.body || "").slice(0, 12000),
  });
  const row = await db.enqueue({ kind, ref: id + ":" + day + ":" + (n + 1), loc: rec.loc, by_pid: by || null, ...(r0 ? { req: r0 } : {}) });
  if (!row) {
    if (r0) { const seen = await db.byReq(kind, r0); if (seen) return answer(seen); }
    return { error: "busy" };
  }
  const r = await deliver({ db, send, cfg, row, to, mail, now });
  return r === "sent" ? { ok: true, to } : r === "held" ? { error: "limit" } : { error: "send_failed" };
}
