import { env } from "@/lib/env";
import { DEVICE_TTL_MS } from "./devices";
import { SESSION_ABSOLUTE_MS } from "./sessions";

/**
 * Served over HTTPS (production, via Cloudflare), the cookie uses the `__Host-`
 * prefix, which the browser only accepts with Secure, Path=/ and no Domain.
 * Plain-http localhost gets a non-Secure cookie so Safari can log in during dev.
 */
const secure = env.APP_ORIGIN.startsWith("https://");

export const SESSION_COOKIE = secure ? "__Host-finance_session" : "finance_session";

export const sessionCookieOptions = {
  httpOnly: true,
  secure,
  sameSite: "strict" as const,
  path: "/",
  maxAge: Math.floor(SESSION_ABSOLUTE_MS / 1000),
};

export const isHttpsOrigin = secure;

/** Marks a browser that has signed in before (see devices.ts). */
export const DEVICE_COOKIE = secure ? "__Host-finance_device" : "finance_device";

export const deviceCookieOptions = {
  httpOnly: true,
  secure,
  sameSite: "strict" as const,
  path: "/",
  maxAge: Math.floor(DEVICE_TTL_MS / 1000),
};
