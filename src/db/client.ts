/**
 * Low-level database opener, shared by the app, CLI scripts and tests.
 * Swapping to Postgres means replacing this file (drizzle-orm/node-postgres)
 * and the dialect in drizzle.config.ts; query code stays the same.
 */
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import * as schema from "./schema";

export type AppDatabase = BetterSQLite3Database<typeof schema> & { $client: Database.Database };
/** The database or an open transaction; query helpers take this so they compose inside transactions. */
export type Db = BaseSQLiteDatabase<"sync", Database.RunResult, typeof schema>;

export const MIGRATIONS_DIR = path.resolve(process.cwd(), "drizzle");

/** True when an existing (not brand-new) database has migrations still to apply. */
export function hasPendingMigrations(sqlite: Database.Database, migrationsDir = MIGRATIONS_DIR): boolean {
  const applied = sqlite
    .prepare("select 1 from sqlite_master where type = 'table' and name = '__drizzle_migrations'")
    .get();
  if (!applied) return false;
  const journal = JSON.parse(fs.readFileSync(path.join(migrationsDir, "meta", "_journal.json"), "utf8")) as {
    entries: unknown[];
  };
  const { n } = sqlite.prepare("select count(*) as n from __drizzle_migrations").get() as { n: number };
  return n < journal.entries.length;
}

export interface OpenOptions {
  migrationsDir?: string;
  /** Runs before migrations are applied to an existing database, e.g. to back it up. */
  beforeMigrate?: (sqlite: Database.Database) => void;
}

/** Open (or create) a database file, apply pragmas and run pending migrations. */
export function openDatabase(
  file: string,
  { migrationsDir = MIGRATIONS_DIR, beforeMigrate }: OpenOptions = {},
): AppDatabase {
  const sqlite = new Database(file);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  sqlite.pragma("synchronous = NORMAL");
  if (beforeMigrate && hasPendingMigrations(sqlite, migrationsDir)) beforeMigrate(sqlite);
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: migrationsDir });
  // Keep the query planner's statistics fresh (SQLite's advice for long-lived connections;
  // the scheduler repeats it hourly). Cheap: it only analyses tables that need it.
  sqlite.pragma("optimize = 0x10002");
  return db;
}
