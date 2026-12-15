// Intuit endpoints from the discovery document, and the intuit_tid support reference.
const FALLBACK = {
  authorization_endpoint: "https://appcenter.intuit.com/connect/oauth2",
  token_endpoint: "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer",
  revocation_endpoint: "https://developer.api.intuit.com/v2/oauth2/tokens/revoke",
};
type Endpoints = typeof FALLBACK;
const cache: Record<string, { at: number; e: Endpoints }> = {};

export async function endpoints(env: string): Promise<Endpoints> {
  const hit = cache[env];
  if (hit && Date.now() - hit.at < 24 * 3600000) return hit.e;
  const doc = env === "production" ? "openid_configuration" : "openid_sandbox_configuration";
  try {
    const r = await fetch("https://developer.api.intuit.com/.well-known/" + doc, {
      headers: { "Accept": "application/json" },
      signal: AbortSignal.timeout(4000),
    });
    if (!r.ok) throw new Error("discovery_" + r.status);
    const d = await r.json();
    const e = { ...FALLBACK };
    for (const k of Object.keys(FALLBACK) as (keyof Endpoints)[]) {
      // Only accept https addresses on intuit.com, since the client secret is sent to them.
      const u = new URL(String(d[k]));
      if (u.protocol !== "https:" || !u.hostname.endsWith(".intuit.com")) throw new Error("discovery_bad_" + k);
      e[k] = u.href;
    }
    cache[env] = { at: Date.now(), e };
    return e;
  } catch (err) {
    console.warn("Intuit discovery failed, using built-in endpoints:", String(err));
    return FALLBACK;
  }
}

export const tidOf = (r: Response) => "intuit_tid=" + (r.headers.get("intuit_tid") || "none");
