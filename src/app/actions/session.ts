"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { SESSION_COOKIE } from "@/lib/auth/cookie";
import { requireSession } from "@/lib/auth/dal";
import { forgetAllDevices } from "@/lib/auth/devices";
import { revokeAllSessions, revokeSessionById, revokeSessionByToken } from "@/lib/auth/sessions";

export async function logoutAction(): Promise<void> {
  const jar = await cookies();
  revokeSessionByToken(getDb(), jar.get(SESSION_COOKIE)?.value);
  jar.delete(SESSION_COOKIE);
  redirect("/login");
}

export async function logoutEverywhereAction(): Promise<void> {
  const session = await requireSession();
  revokeAllSessions(getDb(), session.userId);
  // Also forget trusted devices: a lost phone shouldn't keep skipping the lockout.
  forgetAllDevices(getDb(), session.userId);
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
}

const revokeSchema = z.object({ id: z.string().regex(/^[a-f0-9]{64}$/) });

export async function revokeSessionAction(formData: FormData): Promise<void> {
  const session = await requireSession();
  const parsed = revokeSchema.safeParse({ id: formData.get("id") });
  if (!parsed.success) return;
  if (parsed.data.id === session.id) return logoutAction();
  revokeSessionById(getDb(), session.userId, parsed.data.id);
  revalidatePath("/settings/security");
}
