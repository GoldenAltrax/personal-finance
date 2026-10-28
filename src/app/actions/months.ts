"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { requireSession } from "@/lib/auth/dal";
import { setMonthUnlocked } from "@/lib/months";
import { runFormAction } from "@/lib/flash";

/** Lock or unlock a past month (form fields: ym, unlocked = "true" | "false"). */
export async function setMonthLockAction(formData: FormData): Promise<void> {
  await requireSession();
  await runFormAction(() =>
    setMonthUnlocked(getDb(), String(formData.get("ym")), formData.get("unlocked") === "true"),
  );
  revalidatePath("/", "layout");
}
