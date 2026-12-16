// Dunham Field: QuickBooks Online connection.
// Reads lists and records. Since the drafts change, it can also make a draft invoice for the office,
// but only when the QBO_DRAFTS secret equals the linked environment. It never emails or sends anything.
// Secrets (set in Supabase > Edge Functions > Secrets): QBO_CLIENT_ID, QBO_CLIENT_SECRET, QBO_ENV (sandbox | production),
// QBO_DRAFTS (off | sandbox | production, default off), QBO_DRAFT_AS (invoice | estimate; unset = the office picks in the app,
// unsent invoice to start).
import { createClient } from "npm:@supabase/supabase-js@2";
import { endpoints, tidOf } from "./intuit.ts";
import { isSealed, open, seal } from "./seal.ts";
import { draft, draftsOn, dryRun, forget, plainThrow, type DraftAs, type Io, type PushRow } from "./draft.ts";

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SRV = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ORIGINS = ["https://field.dunhamhvac.com"];
// Read only. TaxCode and TaxRate let the app pick the right sales tax code for each job site.
const ENTITIES = ["Customer", "Invoice", "Item", "Payment", "Vendor", "Bill", "Account", "Estimate", "TaxCode", "TaxRate"];
const SEALED = ["realm_id", "access_token", "refresh_token"] as const;
// The only person who may unlink QuickBooks, or replace a link that is already there.
const OWNER = "daniel";

const cfg = () => {
  const env = (Deno.env.get("QBO_ENV") || "sandbox").toLowerCase() === "production" ? "production" : "sandbox";
  return {
    id: Deno.env.get("QBO_CLIENT_ID") || "",
    secret: Deno.env.get("QBO_CLIENT_SECRET") || "",
    env,
    api: env === "production" ? "https://quickbooks.api.intuit.com" : "https://sandbox-quickbooks.api.intuit.com",
    redirect: `${SB_URL}/functions/v1/qbo-callback`,
    drafts: (Deno.env.get("QBO_DRAFTS") || "off").trim().toLowerCase(),
    // Set: fixed for everyone. Unset: the office setting in the app decides (unsent invoice to start).
    draftAs: (((v) => v === "estimate" || v === "invoice" ? v : "")((Deno.env.get("QBO_DRAFT_AS") || "").trim().toLowerCase())) as DraftAs | "",
  };
};
const admin = createClient(SB_URL, SRV, { auth: { persistSession: false } });

function cors(req: Request) {
  const o = req.headers.get("origin") || "";
  return {
    "Access-Control-Allow-Origin": ORIGINS.includes(o) ? o : ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}
const j = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), "Content-Type": "application/json" } });

async function log(pid: string | null, action: string, ok: boolean, note = "") {
  await admin.from("qbo_log").insert({ pid, action, ok, note: note.slice(0, 300) });
}

async function getConn(c: ReturnType<typeof cfg>) {
  const { data } = await admin.from("qbo_conn").select("*").eq("id", 1).maybeSingle();
  if (!data || data.env !== c.env) return null;
  const out = { ...data };
  const reseal: Record<string, string> = {};
  try {
    for (const k of SEALED) {
      const v: string = data[k];
      if (!v) continue;
      if (isSealed(v)) out[k] = await open(SRV, v);
      else reseal[k] = await seal(SRV, v); // saved before encryption: encrypt it now
    }
  } catch {
    return null; // key changed: connect again
  }
  if (Object.keys(reseal).length) await admin.from("qbo_conn").update(reseal).eq("id", 1).eq("updated_at", data.updated_at);
  return out;
}

async function freshToken(c: ReturnType<typeof cfg>, pid: string) {
  const row = await getConn(c);
  if (!row) throw new Error("not_connected");
  if (new Date(row.access_expires).getTime() - Date.now() > 120000) return row;
  const { token_endpoint } = await endpoints(c.env);
  const r = await fetch(token_endpoint, {
    method: "POST",
    headers: {
      "Authorization": "Basic " + btoa(`${c.id}:${c.secret}`),
      "Content-Type": "application/x-www-form-urlencoded",
      "Accept": "application/json",
    },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: row.refresh_token }),
  });
  await log(pid, "refresh", r.ok, `${r.status} ${tidOf(r)}`);
  if (!r.ok) throw new Error("refresh_failed_" + r.status);
  const t = await r.json();
  const upd = {
    access_token: t.access_token,
    refresh_token: t.refresh_token || row.refresh_token,
    access_expires: new Date(Date.now() + (t.expires_in || 3600) * 1000).toISOString(),
    refresh_expires: t.x_refresh_token_expires_in
      ? new Date(Date.now() + t.x_refresh_token_expires_in * 1000).toISOString()
      : row.refresh_expires,
    updated_at: new Date().toISOString(),
  };
  const saved = await admin.from("qbo_conn").update({
    ...upd,
    access_token: await seal(SRV, upd.access_token),
    refresh_token: await seal(SRV, upd.refresh_token),
  }).eq("id", 1).eq("updated_at", row.updated_at).select("id");
  if (saved.error || saved.data?.length !== 1) throw new Error("connection_changed");
  return { ...row, ...upd };
}

async function qGet(c: ReturnType<typeof cfg>, path: string, pid: string) {
  const row = await freshToken(c, pid);
  const r = await fetch(`${c.api}/v3/company/${row.realm_id}/${path}${path.includes("?") ? "&" : "?"}minorversion=75`, {
    headers: { "Authorization": "Bearer " + row.access_token, "Accept": "application/json" },
  });
  const tid = tidOf(r);
  if (!r.ok) throw Object.assign(new Error("qbo_" + r.status), { tid });
  return { data: await r.json(), tid };
}

// For drafts: answers with the status instead of throwing, so draft.ts can tell "not found" from "down".
const WRITE_PATHS = new Set(["invoice", "estimate"]);
// The company id is kept sealed in qbo_conn, so qbo_push stores only a hash of it.
async function realmKey(realm: string) {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("qbo-push:" + realm)));
  return Array.from(h.slice(0, 12), (b) => b.toString(16).padStart(2, "0")).join("");
}
async function drafter(c: ReturnType<typeof cfg>, pid: string, realm: string, want?: unknown): Promise<Io> {
  const rk = await realmKey(realm);
  const call = async (method: "GET" | "POST", path: string, body?: unknown, requestId?: string) => {
    const row = await freshToken(c, pid);
    if (String(row.realm_id) !== realm) throw new Error("realm_changed");
    const q = new URLSearchParams({ minorversion: "75" });
    if (requestId) q.set("requestid", requestId);
    const r = await fetch(`${c.api}/v3/company/${row.realm_id}/${path}?${q}`, {
      method,
      headers: {
        "Authorization": "Bearer " + row.access_token,
        "Accept": "application/json",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    await log(pid, (method === "POST" ? "draft " : "draft read ") + path.split("/")[0], r.ok, `${r.status} ${tidOf(r)}`);
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
  const sel = () => admin.from("qbo_push").select("*").eq("env", c.env).eq("realm", rk);
  return {
    env: c.env,
    realm: rk,
    switchOn: c.drafts,
    as: c.draftAs || (want === "estimate" ? "estimate" : "invoice"),
    pid,
    now: () => Date.now(),
    newId: () => crypto.randomUUID(),
    read: (path) => {
      // Only plain record reads by numeric id.
      if (!/^(customer|item|taxcode|invoice|estimate)\/\d{1,20}$/.test(path)) throw new Error("read_path");
      return call("GET", path);
    },
    post: (path, requestId, body) => {
      if (!WRITE_PATHS.has(path)) throw new Error("write_path"); // never "send", never anything else
      return call("POST", path, body, requestId);
    },
    getPush: async (bill) => {
      const { data, error } = await sel().eq("bill_id", bill).maybeSingle();
      if (error) throw new Error("push_read");
      return data as PushRow | null;
    },
    claimPush: async (row) => {
      const { error } = await admin.from("qbo_push").insert(row);
      if (!error) return "ok";
      if (error.code === "23505") return "taken";
      throw new Error("push_" + error.code);
    },
    updatePush: async (bill, attempt, patch) => {
      const { data } = await admin.from("qbo_push").update(patch).eq("env", c.env).eq("realm", rk)
        .eq("bill_id", bill).eq("attempt", attempt).select("bill_id");
      return !!(data && data.length);
    },
    deletePush: async (bill, expected) => {
      const { data, error } = await admin.from("qbo_push").delete().eq("env", c.env).eq("realm", rk).eq("bill_id", bill)
        .eq("state", expected.state).eq("attempt", expected.attempt).eq("request_id", expected.request_id).select("bill_id");
      if (error || data?.length !== 1) throw new Error("push_changed");
    },
    // The app's own saved invoice, so a draft goes out with the numbers the office approved.
    bill: async (id) => {
      if (typeof id !== "string" || !id || id.length > 64) return null;
      const { data, error } = await admin.from("bills").select("id,data,updated_at").eq("id", id).maybeSingle();
      if (error) return undefined;
      return data ? { id: String(data.id), data: data.data, updated_at: data.updated_at } : null;
    },
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
  if (req.method !== "POST") return j(req, { error: "method" }, 405);
  const auth = req.headers.get("Authorization") || "";
  const user = createClient(SB_URL, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const [{ data: ok }, { data: pid }] = await Promise.all([user.rpc("my_acct_admin"), user.rpc("my_pid")]);
  if (ok !== true || !pid) return j(req, { error: "not_allowed" }, 403);

  let body: { action?: string; entity?: string; start?: number; draft?: unknown; drafts?: unknown; bill?: string; as?: unknown } = {};
  try { body = await req.json(); } catch { /* empty */ }
  const c = cfg();
  const configured = !!(c.id && c.secret);
  try {
    switch (body.action) {
      case "status": {
        const row = await getConn(c);
        return j(req, {
          configured, env: c.env, redirect: c.redirect,
          connected: row ? { realm: row.realm_id, at: row.connected_at, by: row.connected_by, refresh_expires: row.refresh_expires } : null,
          drafts: draftsOn(c.drafts, c.env) ? { on: true, as: c.draftAs || null, fixed: !!c.draftAs } : { on: false },
        });
      }
      case "start": {
        if (!configured) return j(req, { error: "not_configured" }, 400);
        if (pid !== OWNER && await getConn(c)) return j(req, { error: "not_allowed" }, 403);
        await admin.from("qbo_state").delete().lt("created_at", new Date(Date.now() - 15 * 60000).toISOString());
        const state = crypto.randomUUID();
        await admin.from("qbo_state").insert({ state, pid });
        const u = new URL((await endpoints(c.env)).authorization_endpoint);
        u.search = new URLSearchParams({
          client_id: c.id, response_type: "code", scope: "com.intuit.quickbooks.accounting",
          redirect_uri: c.redirect, state,
        }).toString();
        await log(pid, "start", true, c.env);
        return j(req, { url: u.toString() });
      }
      case "company": {
        const { data: r, tid } = await qGet(c, `companyinfo/${(await getConn(c))?.realm_id}`, pid);
        const ci = r.CompanyInfo || {};
        await log(pid, "company", true, tid);
        return j(req, { name: ci.CompanyName || "", legal: ci.LegalName || "", country: ci.Country || "", env: c.env });
      }
      case "list": {
        const e = String(body.entity || "");
        if (!ENTITIES.includes(e)) return j(req, { error: "entity" }, 400);
        const start = Math.max(1, Math.floor(+(body.start || 1)));
        const q = encodeURIComponent(`select * from ${e} startposition ${start} maxresults 100`);
        const { data: r, tid } = await qGet(c, `query?query=${q}`, pid);
        await log(pid, "list " + e, true, tid);
        return j(req, { entity: e, rows: (r.QueryResponse || {})[e] || [], start });
      }
      case "draft":
      case "draft_forget": {
        if (!draftsOn(c.drafts, c.env)) {
          await log(pid, body.action, false, "drafts off");
          return j(req, { error: "drafts_off", env: c.env }, 403);
        }
        const row = await getConn(c);
        if (!row) return j(req, { error: "not_connected" }, 409);
        let io: Io;
        try { io = await drafter(c, pid, String(row.realm_id), body.as); } catch (e) { return j(req, { error: "qbo", why: [plainThrow(e)] }, 502); }
        const out = body.action === "draft" ? await draft(body.draft as never, io) : await forget(String(body.bill || ""), io);
        await log(pid, body.action, out.status === 200, JSON.stringify(out.body).slice(0, 300));
        return j(req, out.body, out.status);
      }
      // What went to QuickBooks, newest first. Reads the app's own table only. Works with drafts on or off.
      case "draft_list": {
        const row = await getConn(c);
        if (!row) return j(req, { rows: [], connected: false });
        const rk = await realmKey(String(row.realm_id));
        const { data, error } = await admin.from("qbo_push")
          .select("bill_id,state,qbo_type,qbo_id,doc_no,total,pid,at,note,attempt")
          .eq("env", c.env).eq("realm", rk).order("at", { ascending: false }).limit(200);
        if (error) return j(req, { rows: [], missing: error.code === "42P01" });
        return j(req, { rows: data || [], env: c.env });
      }
      // Practice run: checks up to 20 invoices against QuickBooks by reading only. Never writes. Works with drafts on or off.
      case "draft_check": {
        const row = await getConn(c);
        if (!row) return j(req, { error: "not_connected" }, 409);
        const io = await drafter(c, pid, String(row.realm_id));
        const out = await dryRun(body.drafts as never, io);
        await log(pid, "draft_check", true, out.length + " checked, " + out.filter((x) => x.ok).length + " ready");
        return j(req, { env: c.env, results: out });
      }
      case "disconnect": {
        if (pid !== OWNER) {
          await log(pid, "disconnect", false, "not the owner");
          return j(req, { error: "not_allowed" }, 403);
        }
        const row = await getConn(c);
        let note = "";
        if (row && configured) {
          const { revocation_endpoint } = await endpoints(c.env);
          const r = await fetch(revocation_endpoint, {
            method: "POST",
            headers: { "Authorization": "Basic " + btoa(`${c.id}:${c.secret}`), "Content-Type": "application/json", "Accept": "application/json" },
            body: JSON.stringify({ token: row.refresh_token }),
          }).catch(() => null);
          note = r ? `revoke ${r.status} ${tidOf(r)}` : "revoke unreachable";
        }
        await admin.from("qbo_conn").delete().eq("id", 1);
        await log(pid, "disconnect", true, note);
        return j(req, { ok: true });
      }
      default:
        return j(req, { error: "action" }, 400);
    }
  } catch (e) {
    const m = String((e as Error).message || e);
    const tid = (e as { tid?: string }).tid;
    await log(pid, String(body.action), false, tid ? `${m} ${tid}` : m);
    return j(req, { error: m }, m === "not_connected" ? 409 : 502);
  }
});
