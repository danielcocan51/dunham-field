// Dunham Field: AI nameplate reader (server side). NOT DEPLOYED. Built switched off.
// Reads the photos of one equipment nameplate with Claude and sends back the printed fields.
// The tech still checks every field in the app and taps Use before anything is saved.
// Nothing is read unless ALL of these are true:
//   - this function is deployed and the secret ANTHROPIC_API_KEY is set (otherwise the app shows "Not set up")
//   - the settings row "plateai" has on: true
//   - this month's spend in plate_log plus the most one read could cost stays under the monthly cap
// Actions (POST JSON, signed-in staff only, never customers):
//   { action: "status" }                       { ready, on, cap, spent, month }
//   { action: "read", photos: [{media, data}] } up to 3 base64 photos of the same plate
import { createClient } from "npm:@supabase/supabase-js@2";
import Anthropic from "npm:@anthropic-ai/sdk@1";
import { cfgOf, readPlate, monthStart, MODELS, SCHEMA, PROMPT } from "./logic.mjs";

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SRV = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const KEY = Deno.env.get("ANTHROPIC_API_KEY") || "";
const ORIGIN = "https://field.dunhamhvac.com";
const admin = createClient(SB_URL, SRV, { auth: { persistSession: false } });
const ai = KEY ? new Anthropic({ apiKey: KEY, maxRetries: 1, timeout: 45_000 }) : null;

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
  async readsToday(pid: string) {
    const since = new Date(Date.now() - 864e5).toISOString();
    const { count } = await admin.from("plate_log").select("id", { count: "exact", head: true }).eq("pid", pid).gte("created_at", since);
    return count || 0;
  },
  async log(r: any) {
    await admin.from("plate_log").insert({ pid: r.pid, model: r.model, cost: r.cost, ok: r.ok, why: r.why || null, month: monthStart(new Date(r.at)) });
  },
};

// One request to Claude. Returns { json, usage, refused } and never throws for a refusal.
async function call(model: string, photos: { media: string; data: string }[]) {
  if (!ai) throw new Error("not set up");
  const content: any[] = photos.map((p) => ({ type: "image", source: { type: "base64", media_type: p.media, data: p.data } }));
  content.push({ type: "text", text: "Read this nameplate and fill in the fields." });
  const body: any = {
    model,
    max_tokens: 2000,
    system: PROMPT,
    output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
    messages: [{ role: "user", content }],
  };
  let msg: any;
  try {
    msg = model === MODELS.second
      // Sonnet 5.5: if its safety check declines, the API retries once on a fallback model it picks.
      ? await ai.beta.messages.create({ ...body, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" })
      : await ai.messages.create(body);
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new Error("key refused");
    if (e instanceof Anthropic.RateLimitError) throw new Error("busy");
    if (e instanceof Anthropic.BadRequestError) throw new Error("bad request: " + String(e.message).slice(0, 120));
    if (e instanceof Anthropic.APIError) throw new Error("api error " + e.status);
    throw e;
  }
  const usage = msg.usage;
  if (msg.stop_reason === "refusal") return { usage, refused: true };
  if (msg.stop_reason === "max_tokens") return { usage, failed: "cut off" };
  const text = (msg.content || []).find((b: any) => b.type === "text")?.text || "";
  try { return { json: JSON.parse(text), usage }; } catch { return { usage, failed: "no answer" }; }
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
  const c = await cfg();

  if (b.action === "status") {
    return j({ ready: !!KEY, on: c.on, cap: c.cap, spent: Math.round((await db.spentThisMonth()) * 10000) / 10000, month: monthStart() });
  }
  if (b.action === "read") {
    const r = await readPlate({ cfg: c, ready: !!KEY, photos: b.photos, pid: String(pid || ""), db, call });
    return j(r, r.error === "not_set_up" || r.error === "off" ? 409 : 200);
  }
  return j({ error: "unknown action" }, 400);
});
