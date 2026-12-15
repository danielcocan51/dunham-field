// Dunham Field: automatic customer emails (server side). NOT DEPLOYED. Built switched off.
// Sends through Resend (https://resend.com) with the key in the secret RESEND_API_KEY.
// Nothing sends unless ALL of these are true:
//   - this function is deployed and the secrets RESEND_API_KEY, FROM_EMAIL and CRON_SECRET are set
//   - the settings row "emails" has on: true, the kind switched on, and the customer switched on
// Actions (POST JSON):
//   { action: "run" }                      header x-cron-secret. Lines up visit reminders and sends what is queued.
//   { action: "status" }                   accounting admins. Says whether the email service is set up.
//   { action: "send", kind, id, facts }    office and admins. Email invoice, Remind, Email quote.
//   { action: "test", kind }               accounting admins. Sends the sample email of that kind to your own address.
import { createClient } from "npm:@supabase/supabase-js@2";
import "./email-templates.js";
import { cfgOf, runQueue, queueVisits, sendManual, KINDS } from "./logic.mjs";

const T = (globalThis as any).DunhamEmails;
const SB_URL = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SRV = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const KEY = Deno.env.get("RESEND_API_KEY") || "";
const FROM = Deno.env.get("FROM_EMAIL") || ""; // for example: Dunham HVAC <service@dunhamhvac.com>
const CRON = Deno.env.get("CRON_SECRET") || "";
const ORIGIN = "https://field.dunhamhvac.com";
const admin = createClient(SB_URL, SRV, { auth: { persistSession: false } });

const cors = () => ({
  "Access-Control-Allow-Origin": ORIGIN,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});
const j = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(), "Content-Type": "application/json", "Cache-Control": "no-store" } });
const ready = () => !!(KEY && FROM);

const row = (r: any) => (r ? { ...(r.data || {}), id: r.id } : null);
const db = {
  async queued() {
    const { data } = await admin.from("email_log").select("*").eq("status", "queued").in("kind", ["done", "visit"]).lt("tries", 30).order("id").limit(50);
    return data || [];
  },
  async worksForRef(ref: string) {
    const { data } = await admin.from("work").select("id,data").or(`id.eq.${ref.replace(/[^\w-]/g, "")},data->>crew.eq.${ref.replace(/[^\w-]/g, "")}`);
    return (data || []).map(row);
  },
  async worksOn(date: string) {
    const { data } = await admin.from("work").select("id,data").eq("data->>date", date);
    return (data || []).map(row);
  },
  async loc(id: string) { const { data } = await admin.from("locs").select("id,data").eq("id", id).maybeSingle(); return row(data); },
  async bill(id: string) { const { data } = await admin.from("bills").select("id,data").eq("id", id).maybeSingle(); return row(data); },
  async quote(id: string) { const { data } = await admin.from("quotes").select("id,data").eq("id", id).maybeSingle(); return row(data); },
  async units(ids: string[]) {
    if (!ids.length) return [];
    const { data } = await admin.from("units").select("id,data").in("id", ids);
    return (data || []).map(row);
  },
  async people() { const { data } = await admin.from("people").select("id,name,role").eq("active", true).neq("role", "customer"); return data || []; },
  async billing(locId: string) { const { data } = await admin.from("settings").select("data").eq("id", "billing").maybeSingle(); return (data?.data || {})[locId] || {}; },
  async sentSince(iso: string) {
    const { count } = await admin.from("email_log").select("id", { count: "exact", head: true }).eq("status", "sent").gte("sent_at", iso);
    return count || 0;
  },
  async countRef(kind: string, prefix: string) {
    const { count } = await admin.from("email_log").select("id", { count: "exact", head: true }).eq("kind", kind).like("ref", prefix.replace(/[%_]/g, "") + "%");
    return count || 0;
  },
  async enqueue(r: Record<string, unknown>) {
    const { data, error } = await admin.from("email_log").insert(r).select("*").maybeSingle();
    return error ? null : data;
  },
  async update(id: number, patch: Record<string, unknown>) { await admin.from("email_log").update(patch).eq("id", id); },
};
async function cfg() { const { data } = await admin.from("settings").select("data").eq("id", "emails").maybeSingle(); return cfgOf(data?.data); }

async function send(m: { to: string; replyTo: string; bcc: string; subject: string; text: string; html: string }) {
  if (!ready()) throw new Error("Email service not set up");
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: "Bearer " + KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM, to: [m.to], reply_to: m.replyTo, ...(m.bcc ? { bcc: [m.bcc] } : {}), subject: m.subject, text: m.text, html: m.html }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("Email service said " + r.status + (d?.message ? ": " + d.message : ""));
  return d?.id || "";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors() });
  if (req.method !== "POST") return j({ error: "method" }, 405);
  let body: any = {};
  try { body = await req.json(); } catch { /* empty */ }

  if (body.action === "run") {
    if (!CRON || req.headers.get("x-cron-secret") !== CRON) return j({ error: "not_allowed" }, 403);
    const c = await cfg();
    if (!c.on) return j({ ok: true, off: true });
    if (!ready()) return j({ ok: true, ready: false });
    const lined = await queueVisits({ db, cfg: c });
    const r = await runQueue({ db, send, T, cfg: c });
    return j({ ok: true, lined, ...r });
  }

  const auth = req.headers.get("Authorization") || "";
  const user = createClient(SB_URL, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: role } = await user.rpc("my_role");
  const { data: acct } = await user.rpc("my_acct_admin");
  const { data: pid } = await user.rpc("my_pid");
  if (!role || role === "customer") return j({ error: "not_allowed" }, 403);

  if (body.action === "status") {
    if (!acct && !["super", "admin", "office", "foreman"].includes(role)) return j({ error: "not_allowed" }, 403);
    return j({ ready: ready(), from: FROM ? FROM.replace(/^.*</, "").replace(/>.*$/, "") : "" });
  }
  if (body.action === "send") {
    const kind = String(body.kind || "");
    const office = acct || role === "super" || role === "admin" || role === "office" || (kind === "quote" && role === "foreman");
    if (!office) return j({ error: "not_allowed" }, 403);
    if (!ready()) return j({ error: "not_ready" }, 503);
    const r = await sendManual({ db, send, T, cfg: await cfg(), kind, id: String(body.id || ""), facts: body.facts, by: String(pid || "") });
    return j(r, r.error ? (r.error === "not_found" ? 404 : 400) : 200);
  }
  if (body.action === "test") {
    if (!acct) return j({ error: "not_allowed" }, 403);
    if (!ready()) return j({ error: "not_ready" }, 503);
    const kind = KINDS.includes(body.kind) ? body.kind : "done";
    const { data: me } = await admin.from("people").select("email").eq("id", String(pid || "")).maybeSingle();
    if (!me?.email) return j({ error: "no_email" }, 400);
    const c = await cfg();
    const m = T.render(kind, T.sample[kind]);
    const row = await db.enqueue({ kind: "test", ref: "test:" + Date.now(), by_pid: String(pid || "") });
    try {
      await send({ to: me.email, replyTo: c.replyTo, bcc: "", subject: "[Test] " + m.subject, text: m.text, html: m.html });
      if (row) await db.update(row.id, { status: "sent", to_addr: me.email, subject: m.subject, sent_at: new Date().toISOString() });
      return j({ ok: true, to: me.email });
    } catch (e) {
      if (row) await db.update(row.id, { status: "failed", why: String((e as Error).message || e).slice(0, 300) });
      return j({ error: "send_failed" }, 502);
    }
  }
  return j({ error: "action" }, 400);
});
