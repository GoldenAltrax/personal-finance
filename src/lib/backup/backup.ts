/**
 * Database backups: consistent SQLite snapshots in BACKUP_DIR.
 *
 * - Taken with SQLite's online backup API, so they're safe while the app runs.
 * - Written to a temporary file, integrity-checked, then renamed into place,
 *   so a half-written backup never looks like a real one.
 * - Files are readable by the owner only (they hold all your financial data).
 * - Daily backups are kept for 30 days, plus the first of each month for a year.
 *   Manual backups are kept until there are more than 20.
 * - An "upgrade" backup is taken right before database migrations run; the 5
 *   newest are kept.
 *
 * Only files matching this module's naming pattern are ever listed, served or deleted.
 */
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import type { AppDatabase } from "@/db/client";
import { addDays, todayIso } from "@/lib/dates";

export type BackupKind = "daily" | "manual" | "upgrade";

export interface BackupFile {
  name: string;
  kind: BackupKind;
  /** Day the backup was taken (YYYY-MM-DD). */
  date: string;
  createdAt: Date;
  size: number;
}

const NAME_RE = /^finance-(\d{4}-\d{2}-\d{2})-(\d{6})-(daily|manual|upgrade)\.db$/;
export const KEEP_DAILY_DAYS = 30;
export const KEEP_MONTHLY = 12;
export const KEEP_MANUAL = 20;
export const KEEP_UPGRADE = 5;

const pad = (n: number) => String(n).padStart(2, "0");

export function backupName(kind: BackupKind, now: Date): string {
  const time = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `finance-${todayIso(now)}-${time}-${kind}.db`;
}

function parseName(name: string): { date: string; kind: BackupKind } | null {
  const m = NAME_RE.exec(name);
  return m ? { date: m[1], kind: m[3] as BackupKind } : null;
}

export function listBackups(dir: string): BackupFile[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .flatMap((name) => {
      const parsed = parseName(name);
      if (!parsed) return [];
      const stat = fs.statSync(path.join(dir, name));
      return stat.isFile() ? [{ name, ...parsed, createdAt: stat.mtime, size: stat.size }] : [];
    })
    .sort((a, b) => b.name.localeCompare(a.name));
}

/** Full path of a backup by name, or null if the name isn't one of ours or doesn't exist. */
export function backupPath(dir: string, name: string): string | null {
  if (!parseName(name)) return null;
  const full = path.join(dir, name);
  // The pattern already rules out separators; this is belt and braces.
  if (path.dirname(path.resolve(full)) !== path.resolve(dir)) return null;
  return fs.existsSync(full) ? full : null;
}

/** True when a backup file opens and passes SQLite's integrity check. */
export function verifyBackup(file: string): boolean {
  let db: Database.Database | undefined;
  try {
    db = new Database(file, { readonly: true, fileMustExist: true });
    return db.pragma("integrity_check", { simple: true }) === "ok";
  } catch {
    return false;
  } finally {
    db?.close();
  }
}

/** A free name for a new backup: two in the same second get consecutive seconds instead of overwriting. */
function freeName(dir: string, kind: BackupKind, now: Date): { name: string; at: Date } {
  for (let i = 0; i < 60; i++) {
    const at = new Date(now.getTime() + i * 1000);
    const name = backupName(kind, at);
    if (!fs.existsSync(path.join(dir, name))) return { name, at };
  }
  throw new Error("Too many backups in the last minute. Try again shortly.");
}

const cleanUp = (file: string) => {
  for (const suffix of ["", "-wal", "-shm", "-journal"]) fs.rmSync(file + suffix, { force: true });
};

/**
 * Make the copy at `temp` a plain single file (a copy of a WAL database stays in WAL mode,
 * and would restore and open for checking with -wal/-shm sidecars), check it, then move it into place.
 */
function finish(temp: string, final: string) {
  fs.chmodSync(temp, 0o600);
  const copy = new Database(temp);
  copy.pragma("journal_mode = DELETE");
  copy.close();
  if (!verifyBackup(temp)) throw new Error("The backup failed its integrity check.");
  fs.renameSync(temp, final);
}

export async function createBackup(
  db: AppDatabase,
  dir: string,
  kind: BackupKind,
  now: Date = new Date(),
): Promise<BackupFile> {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const { name, at } = freeName(dir, kind, now);
  const final = path.join(dir, name);
  const temp = `${final}.partial`;
  try {
    await db.$client.backup(temp);
    finish(temp, final);
  } finally {
    cleanUp(temp);
  }
  const stat = fs.statSync(final);
  return { name, kind, date: todayIso(at), createdAt: stat.mtime, size: stat.size };
}

/**
 * Synchronous snapshot taken right before migrations run (the database isn't open
 * to the app yet, so the async backup API isn't needed). Throws if it can't be
 * written, so a migration never runs without a way back.
 */
export function backupBeforeUpgrade(sqlite: Database.Database, dir: string, now: Date = new Date()): string {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const { name } = freeName(dir, "upgrade", now);
  const final = path.join(dir, name);
  const temp = `${final}.partial`;
  try {
    sqlite.prepare("VACUUM INTO ?").run(temp);
    finish(temp, final);
  } finally {
    cleanUp(temp);
  }
  pruneBackups(dir, todayIso(now));
  return name;
}

/** Which backups the retention rules would delete. */
export function backupsToPrune(files: readonly BackupFile[], today: string): BackupFile[] {
  const cutoff = addDays(today, -KEEP_DAILY_DAYS);
  const daily = files.filter((f) => f.kind === "daily").sort((a, b) => a.name.localeCompare(b.name));
  // The first daily backup of each month, for the most recent KEEP_MONTHLY months.
  const firstOfMonth = new Map<string, BackupFile>();
  for (const f of daily) if (!firstOfMonth.has(f.date.slice(0, 7))) firstOfMonth.set(f.date.slice(0, 7), f);
  const monthly = new Set([...firstOfMonth.values()].slice(-KEEP_MONTHLY).map((f) => f.name));
  const oldDaily = daily.filter((f) => f.date < cutoff && !monthly.has(f.name));
  const newest = (kind: BackupKind, keep: number) =>
    files
      .filter((f) => f.kind === kind)
      .sort((a, b) => b.name.localeCompare(a.name))
      .slice(keep);
  return [...oldDaily, ...newest("manual", KEEP_MANUAL), ...newest("upgrade", KEEP_UPGRADE)];
}

export function pruneBackups(dir: string, today: string): string[] {
  const doomed = backupsToPrune(listBackups(dir), today);
  for (const f of doomed) fs.rmSync(path.join(dir, f.name), { force: true });
  return doomed.map((f) => f.name);
}

/** Take today's daily backup if there isn't one yet, then apply retention. */
export async function runDailyBackup(
  db: AppDatabase,
  dir: string,
  now: Date = new Date(),
): Promise<BackupFile | null> {
  const today = todayIso(now);
  if (listBackups(dir).some((f) => f.kind === "daily" && f.date === today)) return null;
  const file = await createBackup(db, dir, "daily", now);
  pruneBackups(dir, today);
  return file;
}
