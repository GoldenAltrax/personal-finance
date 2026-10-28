/** Request helpers shared by the proxy and server actions. Pure functions; no Next.js imports. */

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export const isMutation = (method: string) => !SAFE_METHODS.has(method.toUpperCase());

/**
 * CSRF defence for every state-changing request: the browser-set Origin header
 * must exactly match one of our origins. A missing Origin is rejected too.
 */
export function isAllowedOrigin(origin: string | null, allowed: readonly string[]): boolean {
  if (!origin || origin === "null") return false;
  return allowed.includes(origin);
}

/**
 * Client address for display (the Sessions page). Behind Cloudflare Tunnel,
 * CF-Connecting-IP is set by Cloudflare's edge and can't be forged. Otherwise
 * it's the last X-Forwarded-For hop, which a client talking to the app directly
 * can fake, so don't use this for rate limiting; use rateLimitKey.
 */
export function getClientIp(headers: Headers, trustCloudflare: boolean): string {
  if (trustCloudflare) {
    const cf = headers.get("cf-connecting-ip")?.trim();
    if (cf) return cf;
  }
  const xff = headers.get("x-forwarded-for");
  const last = xff?.split(",").at(-1)?.trim();
  return last || headers.get("x-real-ip")?.trim() || "unknown";
}

/**
 * Bucket for the per-network login limit. Only Cloudflare's CF-Connecting-IP is
 * trustworthy; without it, any address header could be forged to get a fresh
 * bucket per request, so every client shares one bucket ("direct"). That is a
 * global limit, which is fine for a single-user app: trusted devices skip it.
 */
export function rateLimitKey(headers: Headers, trustCloudflare: boolean): string {
  if (!trustCloudflare) return "direct";
  return headers.get("cf-connecting-ip")?.trim() || "cloudflare-unknown";
}

/**
 * Validate a post-login redirect target: same-origin absolute path only.
 * Blocks "//evil.com", "/\\evil.com", "https://evil.com" and control characters.
 */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || next.length > 2000) return "/";
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
  if (/[\u0000-\u001f\u007f\\]/.test(next)) return "/";
  try {
    const url = new URL(next, "http://localhost");
    if (url.origin !== "http://localhost") return "/";
    if (url.pathname === "/login") return "/";
    return url.pathname + url.search;
  } catch {
    return "/";
  }
}
