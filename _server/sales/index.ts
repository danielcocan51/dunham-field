// Dunham Field sales: the one server function behind texts, emails, calls, AI replies and website leads.
// All rules (who owns a lead, consent, blocks, hours, limits, switches) are checked in the database; see migration.sql.
// Secrets, typed into Supabase by Daniel and never kept in this file: CRON_SECRET, TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN,
// TWILIO_FROM, TWILIO_API_KEY, TWILIO_API_SECRET, TWILIO_APP_SID, RESEND_API_KEY, SALES_FROM_EMAIL, RESEND_WEBHOOK_SECRET, ANTHROPIC_API_KEY.
// Without a secret, that part says it is not set up and does nothing.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import Anthropic from "npm:@anthropic-ai/sdk@1.24.0";
import { AI_SCHEMA, aiCheck, aiPrompt, buildEmail, holiday, keyword, openSlots, parseForm, resendSigned, same, spamCheck, twilioSigned, twiml, voiceToken, xml } from "./logic.mjs";

const env = (k: string) => (Deno.env.get(k) || "").trim();
const SB_URL = env("SUPABASE_URL"), APP = "https://field.dunhamhvac.com", FN = `${SB_URL}/functions/v1/sales`, OFFICE = "+19513125767";
const db = createClient(SB_URL, env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
const cors = { "Access-Control-Allow-Origin": APP, "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", Vary: "Origin" };
const j = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const x = (inner: string) => new Response(twiml(inner), { headers: { "Content-Type": "text/xml" } });
const rpc = async (fn: string, args: Record<string, unknown> = {}) => { const { data, error } = await db.rpc(fn, args); if (error) throw new Error(`${fn}: ${error.message}`); return data; };
const sha = async (s: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");
const ready = () => ({ text: !!(env("TWILIO_ACCOUNT_SID") && env("TWILIO_AUTH_TOKEN") && env("TWILIO_FROM")), call: !!(env("TWILIO_ACCOUNT_SID") && env("TWILIO_API_KEY") && env("TWILIO_API_SECRET") && env("TWILIO_APP_SID") && env("TWILIO_FROM")), email: !!(env("RESEND_API_KEY") && env("SALES_FROM_EMAIL")), ai: !!env("ANTHROPIC_API_KEY"), timer: !!env("CRON_SECRET"), from: env("TWILIO_FROM"), from_email: env("SALES_FROM_EMAIL") });

// deno-lint-ignore no-explicit-any
type Any = any;
async function sendText(m: Any) {
  const f = env("TWILIO_FROM"), body = new URLSearchParams({ To: m.to, Body: m.body, StatusCallback: `${FN}/sms-status` }); body.set(f.startsWith("MG") ? "MessagingServiceSid" : "From", f);
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${env("TWILIO_ACCOUNT_SID")}/Messages.json`, { method: "POST", headers: { Authorization: "Basic " + btoa(`${env("TWILIO_ACCOUNT_SID")}:${env("TWILIO_AUTH_TOKEN")}`), "Content-Type": "application/x-www-form-urlencoded" }, body, signal: AbortSignal.timeout(20000) });
  const d: Any = await r.json().catch(() => null);
  if (r.ok && d?.sid) return { state: "sent", id: d.sid }; if (r.status >= 400 && r.status < 500 && d) return { state: "failed", error: `${d.code || r.status}`, block: d.code === 21610 }; return { state: "uncertain", error: `http ${r.status}` };
}
async function sendEmail(m: Any, o: Any) {
  const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${env("RESEND_API_KEY")}`, "Content-Type": "application/json", "Idempotency-Key": m.id }, body: JSON.stringify(buildEmail(m, { app: APP, fn: FN, postal: o.postal, from: env("SALES_FROM_EMAIL"), fromName: o.from_name, replyTo: o.reply_to })), signal: AbortSignal.timeout(20000) });
  const d: Any = await r.json().catch(() => null);
  if (r.ok && d?.id) return { state: "sent", id: d.id }; if (r.status >= 400 && r.status < 500 && d) return { state: "failed", error: String(d.message || r.status) }; return { state: "uncertain", error: `http ${r.status}` };
}
async function work(campaigns: boolean) {
  const have = ready(), out = { sent: 0, failed: 0, drafts: 0 };
  if (campaigns) { await rpc("sales_sweep"); await rpc("sales_campaign_tick", { p_holiday: holiday() }); }
  const c: Any = await rpc("sales_claim_messages", { p_limit: 20 });
  for (const m of c.messages) {
    let r: Any; const ok = m.channel === "sms" ? have.text : have.email;
    // A send that may have gone through is marked uncertain and never tried again by itself.
    if (!ok) r = { state: "failed", error: "not_set_up" }; else try { r = m.channel === "sms" ? await sendText(m) : await sendEmail(m, c); } catch (e) { r = { state: "uncertain", error: String((e as Error).name) }; }
    await rpc("sales_finish_message", { p_id: m.id, p_state: r.state, p_provider: r.id ?? null, p_error: r.error ?? null }); if (r.block) await rpc("sales_do_block", { p_addr: m.to, p_channel: "sms", p_reason: "stop", p_lead: null }); r.state === "sent" ? out.sent++ : out.failed++;
  }
  if (have.ai) out.drafts = await drafts();
  return out;
}
async function drafts() {
  let n = 0; const client = new Anthropic({ apiKey: env("ANTHROPIC_API_KEY"), timeout: 45000, maxRetries: 1 });
  for (const f of (await rpc("sales_ai_claim", { p_limit: 3 })) as Any[]) {
    try {
      const slots = openSlots(f.agent, f.busy), p = aiPrompt(f, slots.length > 0);
      const extra = f.model === "claude-haiku-5-5" ? {} : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" };
      const r: Any = await client.beta.messages.create({ model: f.model, max_tokens: 4000, system: p.system, messages: [{ role: "user", content: p.user }], output_config: { effort: "low", format: { type: "json_schema", schema: AI_SCHEMA } }, ...extra } as Any);
      if (r.stop_reason !== "end_turn") throw new Error("stopped: " + r.stop_reason);
      const o = aiCheck(JSON.parse(r.content.filter((b: Any) => b.type === "text").map((b: Any) => b.text).join("")), f, slots);
      await rpc("sales_ai_save", { p_msg: f.message, p_class: o.kind, p_subject: o.subject, p_body: o.reply, p_flag: o.flag }); n++;
    } catch (e) { console.log("ai", (e as Error).message.slice(0, 200)); await rpc("sales_ai_release", { p_msg: f.message }); }
  }
  return n;
}
const later = (p: Promise<unknown>) => { const w = p.catch((e) => console.log("later", String(e).slice(0, 200))); (globalThis as Any).EdgeRuntime?.waitUntil?.(w); return w; };

async function person(req: Request) {
  const auth = req.headers.get("Authorization") || ""; if (!/^Bearer .{20,}/.test(auth)) return null;
  const u = createClient(SB_URL, env("SUPABASE_ANON_KEY"), { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const [{ data: level }, { data: id }] = await Promise.all([u.rpc("sales_level"), u.rpc("my_pid")]); return level && id ? { level, id } : null;
}
async function hook(req: Request, path: string) {
  const raw = await req.text(); if (raw.length > 60000) return null; const p = Object.fromEntries(new URLSearchParams(raw)) as Record<string, string>, q = new URL(req.url).search;
  return await twilioSigned(env("TWILIO_AUTH_TOKEN"), `${FN}/${path}${q}`, p, req.headers.get("X-Twilio-Signature")) && (!p.AccountSid || p.AccountSid === env("TWILIO_ACCOUNT_SID")) ? p : null;
}

Deno.serve(async (req) => {
  const u = new URL(req.url), path = u.pathname.replace(/^.*\/sales\/?/, "").replace(/\/$/, "");
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return j({ error: "method" }, 405);
  try {
    if (path === "tick") { // the timer, every minute
      if (!same(req.headers.get("x-cron-secret"), env("CRON_SECRET"))) return j({ error: "no" }, 401); return j(await work(true));
    }
    if (path === "website") { // the website plugin
      const raw = await req.text(); if (raw.length > 60000) return j({ error: "too_big" }, 413); let b: Any; try { b = JSON.parse(raw); } catch { return j({ error: "json" }, 400); }
      const f: Any = parseForm(b.subject, b.message); if (!f) return j({ ok: true, status: "not_a_form" });
      const s = spamCheck(f), r: Any = await rpc("sales_intake", { p: { ...f, spam: s.spam, spam_why: s.why, hash: await sha(`${b.id}|${b.subject}|${b.message}`) }, p_key: await sha(String(req.headers.get("x-form-key") || "")) });
      if (r.ok && r.lead && ready().ai) later(drafts()); return j(r, r.ok ? 200 : r.code === "bad_key" ? 401 : 503);
    }
    if (path === "unsub") { const t = u.searchParams.get("t") || ""; if (!/^[0-9a-f-]{36}$/.test(t)) return j({ ok: false }, 400); return j({ ok: await rpc("sales_unsubscribe", { p_token: t }) }); }
    if (path === "sms-in") {
      const p = await hook(req, path); if (!p) return j({ error: "signature" }, 403); const k = keyword(p.Body, p.OptOutType), files = +p.NumMedia > 0 ? `${p.Body ? "\n" : ""}(${p.NumMedia} picture${+p.NumMedia > 1 ? "s" : ""} sent. Open them in Twilio.)` : "";
      const r: Any = await rpc("sales_inbound", { p_from: p.From, p_to: p.To, p_body: (p.Body || "") + files, p_sid: p.MessageSid, p_keyword: k });
      if (k === "HELP" && !p.OptOutType && !r.dup) return x(`<Message>Dunham HVAC. Call (951) 312-5767 for help. Reply STOP to opt out.</Message>`); if (k === "STOP" && !p.OptOutType && !r.dup) return x(`<Message>You are opted out and will get no more texts from Dunham HVAC. Reply START to get them again.</Message>`);
      if (!k && ready().ai) later(drafts().then(() => work(false))); return x("");
    }
    if (path === "sms-status") { const p = await hook(req, path); if (!p) return j({ error: "signature" }, 403); await rpc("sales_delivery", { p_provider: p.MessageSid, p_status: p.MessageStatus, p_error: p.ErrorCode || null }); return x(""); }
    if (path === "voice-out") { const p = await hook(req, path); if (!p) return j({ error: "signature" }, 403); const who = String(p.From || "").replace(/^client:/, ""), n = /^[0-9a-f-]{36}$/.test(p.call || "") ? await rpc("sales_call_to", { p_call: p.call, p_person: who, p_provider: p.CallSid }) : null; if (!n) return x("<Say>This call is not allowed.</Say><Hangup/>"); return x(`<Dial callerId="${xml(env("TWILIO_FROM"))}" answerOnBridge="true" timeout="30" action="${xml(FN)}/voice-done"><Number>${xml(n)}</Number></Dial>`); }
    if (path === "voice-done") { const p = await hook(req, path); if (!p) return j({ error: "signature" }, 403); await rpc("sales_call_done", { p_provider: p.CallSid, p_seconds: +p.DialCallDuration || 0 }); return x("<Hangup/>"); }
    if (path === "voice-in") { const p = await hook(req, path); if (!p) return j({ error: "signature" }, 403); await rpc("sales_call_in", { p_from: p.From, p_provider: p.CallSid }); return x(`<Dial timeout="25">${OFFICE}</Dial>`); }
    if (path === "email-events") {
      const raw = await req.text(); if (!await resendSigned(env("RESEND_WEBHOOK_SECRET"), req.headers.get("svix-id"), req.headers.get("svix-timestamp"), raw, req.headers.get("svix-signature"))) return j({ error: "signature" }, 403);
      const e = JSON.parse(raw), s = ({ "email.delivered": "delivered", "email.bounced": "bounced", "email.complained": "complained" } as Any)[e.type]; if (s) await rpc("sales_delivery", { p_provider: e.data?.email_id, p_status: s, p_error: e.data?.bounce?.message || null }); return j({ ok: true });
    }
    // Everything below needs a signed-in person who has Sales.
    const me = await person(req); if (!me) return j({ error: "not_allowed" }, 403);
    if (path === "status") return j(ready());
    if (path === "send-now") return j(await work(false));
    if (path === "voice-token") { if (!ready().call) return j({ error: "not_set_up" }, 409); return j({ token: await voiceToken({ account: env("TWILIO_ACCOUNT_SID"), key: env("TWILIO_API_KEY"), secret: env("TWILIO_API_SECRET"), app: env("TWILIO_APP_SID"), who: me.id }) }); }
    return j({ error: "not_found" }, 404);
  } catch (e) { console.log(path, String((e as Error).message).slice(0, 300)); return j({ error: "server" }, 500); }
});
