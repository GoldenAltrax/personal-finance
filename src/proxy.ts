import type { NextRequest } from "next/server";
import { getDb } from "@/db";
import { SESSION_COOKIE, isHttpsOrigin } from "@/lib/auth/cookie";
import { validateSessionToken } from "@/lib/auth/sessions";
import { env } from "@/lib/env";
import { handleRequest } from "@/lib/security/proxy-handler";

export function proxy(req: NextRequest) {
  return handleRequest(req, {
    appOrigin: env.APP_ORIGIN,
    isDev: env.NODE_ENV === "development",
    https: isHttpsOrigin,
    cookieName: SESSION_COOKIE,
    validateSession: (token) => validateSessionToken(getDb(), token, { touch: true }) !== null,
  });
}

export const config = {
  // Everything except immutable build assets. Prefetches are included on purpose:
  // they carry page data and must be authenticated too. The image optimiser
  // (/_next/image) is not excluded: it's unused here and fetches URLs server-side.
  matcher: ["/((?!_next/static|favicon\\.ico).*)"],
};
