"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import type { ActionState } from "@/lib/action-state";
import { requireSession } from "@/lib/auth/dal";
import { createBackup, pruneBackups } from "@/lib/backup/backup";
import { backupDir } from "@/lib/backup/location";
import { todayIso } from "@/lib/dates";

export async function backupNowAction(): Promise<ActionState> {
  await requireSession();
  try {
    const file = await createBackup(getDb(), backupDir(), "manual");
    pruneBackups(backupDir(), todayIso());
    revalidatePath("/settings/backups");
    return { ok: true, at: Date.now(), message: `Saved ${file.name}.` };
  } catch (err) {
    console.error("[backup] manual backup failed:", err);
    return { error: "The backup couldn't be written. Check that the backup folder exists and is writable." };
  }
}
