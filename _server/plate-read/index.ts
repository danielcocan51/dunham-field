// Dunham Field: AI nameplate reader (server side). Deployed Dec 22, 2026; switched on and off in the app.
// Reads every photo of one unit together with Claude, and looks up the maker's spec for that exact model on the web.
// The tech still checks every line in the app and taps Use before anything is saved.
// Nothing runs unless ALL of these are true:
//   - this function is deployed and the secret ANTHROPIC_API_KEY is set (otherwise the app shows "Not set up")
//   - the settings row "plateai" has on: true (and look not false, for the lookup)
//   - this month's spend in plate_log plus the most one call could cost stays under the monthly cap
// Actions (POST JSON, signed-in staff only, never customers):
//   { action: "status" }                                   { ready, on, look, cap, spent, month }
//   { action: "read", photos: [{media, data}], skip: [] }  up to 8 photos of the same unit
//   { action: "specs", make, model }                       the maker's spec for that model, cached per model
//   { action: "compare", make, model }                     accounting admins: the same lookup on both models, not cached
//   trial: true on read or specs lets an accounting admin try it while it is still switched off
import { createClient } from "npm:@supabase/supabase-js@2";
import Anthropic from "npm:@anthropic-ai/sdk@1";
import { cfgOf, readPlate, lookupSpecs, monthStart, MODELS, SCHEMA, PROMPT, LOOK_TOOL, lookPrompt, LIMITS, kindNote } from "./logic.mjs";

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SRV = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
// A key pasted with a line break, a space or quotes around it fails every call, so those are taken off.
const RAW = Deno.env.get("ANTHROPIC_API_KEY") || "";
const KEY0 = RAW.replace(/\s+/g, "").replace(/^["']+|["']+$/g, "");
// A key pasted with other text around it (a line from a page or a command): use the one Claude API key inside, if there is exactly one.
const API_RE = /sk-ant-api[0-9]*-[A-Za-z0-9_-]{20,}/g;
const INSIDE = /^sk-ant-/.test(KEY0) ? [] : (RAW.match(API_RE) || []).length ? RAW.match(API_RE)! : KEY0.match(API_RE) || [];
const KEY = INSIDE.length === 1 ? INSIDE[0] : KEY0;
// Only says whether the key looks right, never any part of it.
const KEY_NOTE = !KEY ? "" : !/^sk-ant-[A-Za-z0-9_-]+$/.test(KEY) ? "odd" : KEY !== RAW ? "cleaned" : "ok";
// The kind of key by its fixed start (api, oat, admin), and its length. Never the key itself.
// When it isn't a Claude key, a hint at what was pasted instead, from public formats only (never any of its characters).
const KEY_HINT = INSIDE.length === 1 ? ", taken from the extra text saved around it" : /^sk-ant-/.test(KEY) ? "" : /^eyJ[\w-]*\.[\w-]+\.[\w-]*$/.test(KEY) ? ", looks like a sign-in token (JWT)"
  : /^sb_/.test(KEY) ? ", looks like a Supabase key" : INSIDE.length > 1 ? ", has more than one Claude key inside" : KEY.includes("sk-ant-") ? ", has a Claude " + [...new Set((KEY.match(/sk-ant-[a-z]+/g) || []).map((x: string) => x.slice(7)))].join(" and ") + " key inside with extra text around it"
  : /^sk-/.test(KEY) ? ", looks like another company's key" : "";
const KEY_KIND = (KEY.match(/^sk-ant-([a-z]+)/) || [, "other"])[1] + ", " + KEY.length + " long, " + KEY_NOTE + KEY_HINT;
const ORIGIN = "https://field.dunhamhvac.com";
const admin = createClient(SB_URL, SRV, { auth: { persistSession: false } });
const ai = KEY ? new Anthropic({ apiKey: KEY, authToken: null, maxRetries: 1, timeout: 120_000 }) : null;

const cors = () => ({
  "Access-Control-Allow-Origin": ORIGIN,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});
const j = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(), "Content-Type": "application/json", "Cache-Control": "no-store" } });

async function cfg() { const { data } = await admin.from("settings").select("data").eq("id", "plateai").maybeSingle(); return cfgOf(data?.data); }
const db = {
  async spentThisMonth() {
    const { data } = await admin.from("plate_log").select("cost").eq("month", monthStart());
    return (data || []).reduce((a: number, r: any) => a + Number(r.cost || 0), 0);
  },
  async countToday(pid: string, kind: string) {
    const since = new Date(Date.now() - 864e5).toISOString();
    const q = admin.from("plate_log").select("id", { count: "exact", head: true }).eq("pid", pid).gte("created_at", since);
    const { count } = await (kind === "read" ? q.eq("kind", "read") : q.in("kind", ["specs", "compare"]));
    return count || 0;
  },
  async log(r: any) {
    await admin.from("plate_log").insert({ pid: r.pid, kind: r.kind, model: r.model, cost: r.cost, ok: r.ok, why: r.why || null, month: monthStart(new Date(r.at)) });
  },
  async cached(key: string) { const { data } = await admin.from("plate_specs").select("specs,model_used,created_at").eq("key", key).maybeSingle(); return data; },
  async store(key: string, r: any) { await admin.from("plate_specs").upsert({ key, make: r.make, model: r.model, specs: r.specs, model_used: r.model_used, created_at: new Date().toISOString() }); },
};

const ERR = (e: unknown) => {
  if (e instanceof Anthropic.AuthenticationError) return new Error("key refused (" + KEY_KIND + "): " + String((e as any).message || "").replace(/sk-ant-[A-Za-z0-9_-]+/g, "[key]").slice(0, 120));
  if (e instanceof Anthropic.RateLimitError) return new Error("busy");
  if (e instanceof Anthropic.BadRequestError) return new Error("bad request: " + String((e as any).message).slice(0, 160));
  if (e instanceof Anthropic.APIError) return new Error("api error " + (e as any).status);
  return e as Error;
};
// Sonnet 5.6: if its safety check declines, the API retries once on a fallback model it picks.
async function create(body: any) {
  if (!ai) throw new Error("not set up");
  try {
    return body.model === MODELS.second
      ? await ai.beta.messages.create({ ...body, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" })
      : await ai.messages.create(body);
  } catch (e) { throw ERR(e); }
}

// Job 1: one request with every photo, numbered.
async function callRead(model: string, photos: { media: string; data: string }[], skip: string[], kind = "") {
  const content: any[] = [];
  photos.forEach((p, i) => {
    content.push({ type: "text", text: `Photo ${i + 1}:` });
    content.push({ type: "image", source: { type: "base64", media_type: p.media, data: p.data } });
  });
  content.push({ type: "text", text: (kind ? kindNote(kind) + " " : "") + "Read these photos of one unit." + (skip.length ? " The tech can't get these photos, so don't ask for them: " + skip.join(", ") + "." : "") });
  const msg: any = await create({
    model, max_tokens: 6000, system: PROMPT,
    output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
    messages: [{ role: "user", content }],
  });
  const usage = msg.usage;
  if (msg.stop_reason === "refusal") return { usage, refused: true };
  if (msg.stop_reason === "max_tokens" || msg.stop_reason === "schema_enforcement_failed") return { usage, failed: msg.stop_reason };
  const text = [...(msg.content || [])].reverse().find((b: any) => b.type === "text")?.text || "";
  try { return { json: JSON.parse(text), usage }; } catch { return { usage, failed: "no answer" }; }
}

// Every URL that a search or fetch result in this answer contained.
function urlsIn(blocks: any[], seen: Set<string>) {
  const walk = (x: any) => {
    if (!x || typeof x !== "object") return;
    if (Array.isArray(x)) return x.forEach(walk);
    if (typeof x.url === "string") seen.add(x.url);
    for (const k of Object.keys(x)) if (k !== "encrypted_content" && typeof x[k] === "object") walk(x[k]);
  };
  for (const b of blocks || []) if (typeof b?.type === "string" && b.type.endsWith("_tool_result")) walk(b);
}

// Job 2: web search and fetch on Anthropic's servers, then the answer through the report_specs tool.
async function callLook(model: string, make: string, modelNo: string, kind = "") {
  const messages: any[] = [{ role: "user", content: lookPrompt(make, modelNo, kind) }];
  const usages: any[] = [], seen = new Set<string>();
  const tools: any[] = [
    { type: "web_search_20260318", name: "web_search", max_uses: LIMITS.searches, user_location: { type: "approximate", country: "US", region: "California", timezone: "America/Los_Angeles" } },
    { type: "web_fetch_20260318", name: "web_fetch", max_uses: LIMITS.fetches, max_content_tokens: LIMITS.fetchTokens },
    LOOK_TOOL,
  ];
  for (let turn = 0; turn < 4; turn++) {
    const msg: any = await create({ model, max_tokens: 16000, output_config: { effort: "medium" }, tools, tool_choice: { type: "auto" }, messages });
    usages.push(msg.usage);
    urlsIn(msg.content, seen);
    if (msg.stop_reason === "refusal") return { usages, seen, refused: true };
    const rep = (msg.content || []).find((b: any) => b.type === "tool_use" && b.name === "report_specs");
    if (rep) return { usages, seen, json: rep.input };
    if (msg.stop_reason === "pause_turn") { messages.push({ role: "assistant", content: msg.content }); continue; }
    if (msg.stop_reason === "end_turn" || msg.stop_reason === "max_tokens") {
      // It answered in words, or ran out of room. Ask once for the report. A tool call cut off by the limit is left out.
      const kept = (msg.content || []).filter((b: any) => msg.stop_reason !== "max_tokens" || b.type !== "tool_use");
      if (!kept.length || turn === 3) return { usages, seen, failed: String(msg.stop_reason) };
      messages.push({ role: "assistant", content: kept }, { role: "user", content: "Now call report_specs with what you found." });
      continue;
    }
    return { usages, seen, failed: String(msg.stop_reason) };
  }
  return { usages, seen, failed: "no answer" };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors() });
  if (req.method !== "POST") return j({ error: "post only" }, 405);
  const auth = req.headers.get("Authorization") || "";
  const user = createClient(SB_URL, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: role } = await user.rpc("my_role");
  if (!role || role === "customer") return j({ error: "not allowed" }, 403);
  const { data: pid } = await user.rpc("my_pid");
  let b: any = {};
  try { b = await req.json(); } catch { return j({ error: "bad json" }, 400); }
  let c = await cfg();
  const who = String(pid || "");
  // Accounting admins can try the reader on their own phone while it is still off for everyone else.
  if (b.trial && (!c.on || !c.look) && ["read", "specs"].includes(b.action)) {
    const { data: acct } = await user.rpc("my_acct_admin");
    if (acct) c = { ...c, on: true, look: true };
  }

  if (b.action === "status") {
    return j({ ready: !!KEY, key: KEY_NOTE, on: c.on, look: c.look, cap: c.cap, spent: Math.round((await db.spentThisMonth()) * 10000) / 10000, month: monthStart() });
  }
  if (b.action === "read") {
    const r = await readPlate({ cfg: c, ready: !!KEY, photos: b.photos, skip: b.skip, kind: b.kind, pid: who, db, call: callRead });
    return j(r, r.error === "not_set_up" || r.error === "off" ? 409 : 200);
  }
  if (b.action === "specs") {
    const r = await lookupSpecs({ cfg: c, ready: !!KEY, make: b.make, model: b.model, kind: b.kind, pid: who, db, call: callLook });
    return j(r, r.error === "not_set_up" || r.error === "off" ? 409 : 200);
  }
  if (b.action === "compare") {
    const { data: acct } = await user.rpc("my_acct_admin");
    if (!acct) return j({ error: "not allowed" }, 403);
    const out: any = {};
    for (const m of [MODELS.first, MODELS.second]) out[m] = await lookupSpecs({ cfg: { ...c, on: true, look: true }, ready: !!KEY, make: b.make, model: b.model, pid: who, db, call: callLook, force: m });
    return j(out);
  }
  return j({ error: "unknown action" }, 400);
});
