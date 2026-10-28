/**
 * Apply pending migrations to the real (or demo) database.
 * The app also migrates on startup; this is for running it explicitly.
 *
 *   npm run db:migrate            # DATABASE_PATH
 *   npm run db:migrate -- --demo  # DEMO_DATABASE_PATH
 */
import fs from "node:fs";
import path from "node:path";
import { openDatabase } from "../src/db/client";
import { backupBeforeUpgrade } from "../src/lib/backup/backup";

const demo = process.argv.includes("--demo");
const file = path.resolve(
  (demo ? process.env.DEMO_DATABASE_PATH : process.env.DATABASE_PATH) ??
    (demo ? "./data/demo.db" : "./data/finance.db"),
);
// Same folders the app uses (demo backups live in their own subfolder).
const backups = path.resolve(process.env.BACKUP_DIR ?? "./backups", demo ? "demo" : ".");
fs.mkdirSync(path.dirname(file), { recursive: true });
const db = openDatabase(file, {
  beforeMigrate: (sqlite) =>
    console.log(`Backed up to ${path.join(backups, backupBeforeUpgrade(sqlite, backups))}`),
});
const tables = db.$client
  .prepare("select count(*) n from sqlite_master where type = 'table' and name not like 'sqlite_%'")
  .get() as { n: number };
db.$client.close();
console.log(`Migrated ${file} (${tables.n} tables)`);
