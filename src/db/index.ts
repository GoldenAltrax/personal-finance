import "server-only";
import fs from "node:fs";
import path from "node:path";
import { backupBeforeUpgrade } from "@/lib/backup/backup";
import { backupDir } from "@/lib/backup/location";
import { env } from "@/lib/env";
import { openDatabase, type AppDatabase } from "./client";

export type { AppDatabase };

const globalForDb = globalThis as unknown as { __financeDb?: AppDatabase };

/** Process-wide database handle. Demo mode (`npm run dev:demo`) uses a separate file. */
export function getDb(): AppDatabase {
  if (!globalForDb.__financeDb) {
    // env.ts refuses demo mode when both paths are the same file.
    const file = path.resolve(env.DEMO_MODE ? env.DEMO_DATABASE_PATH : env.DATABASE_PATH);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    globalForDb.__financeDb = openDatabase(file, {
      beforeMigrate: (sqlite) => {
        const name = backupBeforeUpgrade(sqlite, backupDir());
        console.log(`[backup] wrote ${name} before upgrading the database`);
      },
    });
  }
  return globalForDb.__financeDb;
}
