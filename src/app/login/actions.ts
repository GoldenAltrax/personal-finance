"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db";
import { DEVICE_COOKIE, SESSION_COOKIE, deviceCookieOptions, sessionCookieOptions } from "@/lib/auth/cookie";
import { attemptLogin } from "@/lib/auth/login";
import { PASSWORD_MAX_LENGTH } from "@/lib/auth/password";
import { env } from "@/lib/env";
import { getClientIp, rateLimitKey, safeNextPath } from "@/lib/security/request";

const loginSchema = z.object({
  username: z.string().trim().min(1).max(64),
  password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
  next: z.string().max(2000).optional(),
});

export interface LoginState {
  error?: string;
}

const minutes = (ms: number) => Math.max(1, Math.ceil(ms / 60000));

export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = loginSchema.safeParse({
    username: formData.get("username"),
    password: formData.get("password"),
    next: formData.get("next") ?? undefined,
  });
  if (!parsed.success) return { error: "Enter your username and password." };

  const h = await headers();
  const jar = await cookies();
  const result = await attemptLogin(getDb(), {
    username: parsed.data.username,
    password: parsed.data.password,
    ip: rateLimitKey(h, env.TRUST_CLOUDFLARE),
    displayIp: getClientIp(h, env.TRUST_CLOUDFLARE),
    userAgent: h.get("user-agent"),
    deviceToken: jar.get(DEVICE_COOKIE)?.value,
  });

  if (!result.ok) {
    switch (result.reason) {
      case "locked":
        return { error: `Too many failed attempts. Try again in ${minutes(result.retryAfterMs ?? 0)} min.` };
      case "rate_limited":
        return { error: "Too many attempts from this network. Try again later." };
      default:
        return { error: "Incorrect username or password." };
    }
  }

  jar.set(SESSION_COOKIE, result.token, sessionCookieOptions);
  jar.set(DEVICE_COOKIE, result.deviceToken, deviceCookieOptions);
  redirect(safeNextPath(parsed.data.next));
}
