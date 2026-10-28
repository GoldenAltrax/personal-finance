/**
 * Request gatekeeper, run by src/proxy.ts on every request except static build assets.
 *
 * Deny by default: every path requires a valid session unless listed in
 * PUBLIC_PATHS. The session is checked against the database here (not just
 * "cookie present"), and checked again in every page and server action via
 * requireSession(), so a matcher mistake can't silently expose data.
 */
import { NextResponse, type NextRequest } from "next/server";
import { buildCsp, createNonce, securityHeaders } from "./headers";
import { isAllowedOrigin, isMutation } from "./request";

export const PUBLIC_PATHS = new Set(["/login", "/robots.txt"]);

export interface ProxyDeps {
  appOrigin: string;
  isDev: boolean;
  https: boolean;
  cookieName: string;
  /** Returns true if the token belongs to a live session (and extends it). */
  validateSession: (token: string) => boolean;
}

export function handleRequest(req: NextRequest, deps: ProxyDeps): NextResponse {
  const nonce = createNonce();
  const csp = buildCsp(nonce, { isDev: deps.isDev, https: deps.https });
  const headers = securityHeaders({ csp, https: deps.https });
  const finish = (res: NextResponse) => {
    for (const [k, v] of Object.entries(headers)) res.headers.set(k, v);
    return res;
  };

  const { pathname, search } = req.nextUrl;
  const isApi = pathname === "/api" || pathname.startsWith("/api/");

  // CSRF: any state-changing request must come from our own origin.
  if (isMutation(req.method)) {
    const allowed = deps.isDev ? [deps.appOrigin, req.nextUrl.origin] : [deps.appOrigin];
    if (!isAllowedOrigin(req.headers.get("origin"), allowed)) {
      return finish(NextResponse.json({ error: "forbidden" }, { status: 403 }));
    }
  }

  const token = req.cookies.get(deps.cookieName)?.value;
  const authed = token ? deps.validateSession(token) : false;
  const isPublic = PUBLIC_PATHS.has(pathname);

  if (!authed && !isPublic) {
    let res: NextResponse;
    if (isApi || req.method !== "GET") {
      res = NextResponse.json({ error: "unauthorized" }, { status: 401 });
    } else {
      const login = new URL("/login", req.nextUrl);
      if (pathname !== "/") login.searchParams.set("next", pathname + search);
      res = NextResponse.redirect(login);
    }
    if (token) res.cookies.delete(deps.cookieName);
    return finish(res);
  }

  if (authed && pathname === "/login" && req.method === "GET") {
    return finish(NextResponse.redirect(new URL("/", req.nextUrl)));
  }

  // Next.js reads the nonce from the request's CSP header and applies it to its own scripts.
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  return finish(NextResponse.next({ request: { headers: requestHeaders } }));
}
