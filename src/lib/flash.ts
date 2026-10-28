/**
 * One-off messages from server actions that have no form state to return them
 * in (delete, archive, lock buttons). The action stores the message in a
 * short-lived cookie; the app layout shows it once and the browser clears it.
 * Only UserError messages go here, which are safe to show as-is.
 */
import "server-only";
import { cookies } from "next/headers";
import { runAction, type ActionState } from "./action-state";
import { isHttpsOrigin } from "./auth/cookie";

export const FLASH_COOKIE = "finance_flash";

export interface Flash {
  message: string;
  /** Distinguishes the same message shown twice in a row. */
  at: number;
}

/** runAction for buttons without form state: a UserError is shown as a flash message. */
export async function runFormAction(fn: () => unknown): Promise<ActionState> {
  const result = await runAction(fn);
  if (result.error) {
    (await cookies()).set(FLASH_COOKIE, JSON.stringify({ message: result.error, at: Date.now() }), {
      // Read and cleared by the browser after it's shown.
      httpOnly: false,
      secure: isHttpsOrigin,
      sameSite: "strict",
      path: "/",
      maxAge: 60,
    });
  }
  return result;
}

export async function readFlash(): Promise<Flash | null> {
  const raw = (await cookies()).get(FLASH_COOKIE)?.value;
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === "object" &&
      "message" in parsed &&
      typeof parsed.message === "string" &&
      "at" in parsed &&
      typeof parsed.at === "number"
    ) {
      return { message: parsed.message.slice(0, 300), at: parsed.at };
    }
  } catch {
    // Ignore a malformed cookie.
  }
  return null;
}
