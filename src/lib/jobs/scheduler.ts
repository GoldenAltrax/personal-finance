/**
 * In-process background jobs, started once per server by src/instrumentation.ts.
 * Each job is idempotent, so a missed or repeated run is harmless.
 */
import { getDb } from "@/db";
import { runDailyBackup } from "@/lib/backup/backup";
import { backupDir } from "@/lib/backup/location";
import { todayIso } from "@/lib/dates";
import { env } from "@/lib/env";
import { resolveRate } from "@/lib/fx-rates";
import { postDueRecurring } from "@/lib/recurring/recurring";

const HOUR = 60 * 60 * 1000;
const state = globalThis as unknown as {
  __financeScheduler?: boolean;
  __financeJobRunning?: boolean;
  __financeBackupRunning?: boolean;
};

export async function runRecurringJob(): Promise<void> {
  if (state.__financeJobRunning) return;
  state.__financeJobRunning = true;
  try {
    const db = getDb();
    const added = await postDueRecurring(db, {
      today: todayIso(),
      rateFor: (date) => resolveRate(db, date, { autoFetch: env.FX_AUTO_FETCH }),
    });
    if (added) console.log(`[recurring] added ${added} transaction${added === 1 ? "" : "s"}`);
  } catch (err) {
    console.error("[recurring] run failed:", err);
  } finally {
    state.__financeJobRunning = false;
  }
}

/** Take today's backup if it hasn't been taken yet. */
export async function runBackupJob(): Promise<void> {
  if (state.__financeBackupRunning) return;
  state.__financeBackupRunning = true;
  try {
    const file = await runDailyBackup(getDb(), backupDir());
    if (file) console.log(`[backup] wrote ${file.name}`);
  } catch (err) {
    console.error("[backup] failed:", err);
  } finally {
    state.__financeBackupRunning = false;
  }
}

export function startScheduler(): void {
  if (state.__financeScheduler) return;
  state.__financeScheduler = true;
  const tick = () => {
    void runRecurringJob();
    void runBackupJob();
    try {
      getDb().$client.pragma("optimize");
    } catch (err) {
      console.error("[db] optimize failed:", err);
    }
  };
  tick();
  setInterval(tick, HOUR).unref();
}
