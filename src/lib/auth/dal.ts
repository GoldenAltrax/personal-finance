/**
 * Data Access Layer for auth. Every page, server action and route handler that
 * touches data must call requireSession() itself; the proxy is a second line
 * of defence, not the only one.
 */
import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { SESSION_COOKIE } from "./cookie";
import { validateSessionToken, type SessionInfo } from "./sessions";

export const getCurrentSession = cache(async (): Promise<SessionInfo | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return validateSessionToken(getDb(), token);
});

/** For pages and server actions: redirects to /login when there's no valid session. */
export async function requireSession(): Promise<SessionInfo> {
  const session = await getCurrentSession();
  if (!session) redirect("/login");
  return session;
}

/** For route handlers: returns a 401 response instead of redirecting. */
export async function requireApiSession(): Promise<SessionInfo | Response> {
  const session = await getCurrentSession();
  return session ?? Response.json({ error: "unauthorized" }, { status: 401 });
}
