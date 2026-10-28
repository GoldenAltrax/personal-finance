import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MIGRATIONS_DIR, hasPendingMigrations, openDatabase, type AppDatabase } from "@/db/client";
import { categories } from "@/db/schema";
import {
  KEEP_UPGRADE,
  backupBeforeUpgrade,
  backupPath,
  backupsToPrune,
  createBackup,
  listBackups,
  runDailyBackup,
  verifyBackup,
  type BackupFile,
} from "./backup";

let dir: string;
let db: AppDatabase;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "finance-backup-"));
  db = openDatabase(path.join(dir, "live.db"));
  db.insert(categories).values({ name: "Food", kind: "expense" }).run();
});
afterEach(() => {
  db.$client.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const backups = () => path.join(dir, "backups");

describe("createBackup", () => {
  it("writes a verified, owner-only copy with the data in it", async () => {
    const file = await createBackup(db, backups(), "manual", new Date("2026-10-27T14:05:09"));
    expect(file).toMatchObject({
      name: "finance-2026-10-27-140509-manual.db",
      kind: "manual",
      date: "2026-10-27",
    });
    const full = path.join(backups(), file.name);
    expect(fs.statSync(full).mode & 0o777).toBe(0o600);
    expect(verifyBackup(full)).toBe(true);
    const copy = new Database(full, { readonly: true });
    expect(copy.prepare("select name from categories").all()).toEqual([{ name: "Food" }]);
    copy.close();
    // Exactly one file: no temporary file or -wal/-shm sidecars left behind, even after opening it.
    expect(fs.readdirSync(backups())).toEqual([file.name]);
    expect(new Database(full, { readonly: true }).pragma("journal_mode", { simple: true })).toBe("delete");
  });

  it("never overwrites a backup taken in the same second", async () => {
    const now = new Date("2026-10-27T14:05:09");
    const a = await createBackup(db, backups(), "manual", now);
    const b = await createBackup(db, backups(), "manual", now);
    expect([a.name, b.name]).toEqual([
      "finance-2026-10-27-140509-manual.db",
      "finance-2026-10-27-140510-manual.db",
    ]);
    expect(listBackups(backups())).toHaveLength(2);
  });

  it("verifyBackup rejects files that aren't sound databases", () => {
    const bad = path.join(dir, "bad.db");
    fs.writeFileSync(bad, "not a database");
    expect(verifyBackup(bad)).toBe(false);
    expect(verifyBackup(path.join(dir, "missing.db"))).toBe(false);
  });
});

describe("listing and serving", () => {
  it("only knows about its own files", async () => {
    await createBackup(db, backups(), "daily", new Date("2026-10-26T03:00:00"));
    await createBackup(db, backups(), "manual", new Date("2026-10-27T10:00:00"));
    fs.writeFileSync(path.join(backups(), "notes.txt"), "x");
    fs.writeFileSync(path.join(backups(), "finance-2026-10-27-100000-manual.db.partial"), "x");
    expect(listBackups(backups()).map((f) => [f.name, f.kind])).toEqual([
      ["finance-2026-10-27-100000-manual.db", "manual"],
      ["finance-2026-10-26-030000-daily.db", "daily"],
    ]);
    expect(backupPath(backups(), "finance-2026-10-26-030000-daily.db")).toBe(
      path.join(backups(), "finance-2026-10-26-030000-daily.db"),
    );
    for (const bad of [
      "notes.txt",
      "../live.db",
      "finance-2026-10-26-030000-daily.db/../../live.db",
      "finance-2020-01-01-000000-daily.db",
    ]) {
      expect(backupPath(backups(), bad)).toBeNull();
    }
    expect(listBackups(path.join(dir, "nope"))).toEqual([]);
  });
});

describe("runDailyBackup", () => {
  it("takes one backup a day", async () => {
    expect(await runDailyBackup(db, backups(), new Date("2026-10-27T01:00:00"))).not.toBeNull();
    expect(await runDailyBackup(db, backups(), new Date("2026-10-27T13:00:00"))).toBeNull();
    expect(await runDailyBackup(db, backups(), new Date("2026-10-28T01:00:00"))).not.toBeNull();
    expect(listBackups(backups())).toHaveLength(2);
  });
});

describe("backupsToPrune", () => {
  const file = (date: string, kind: "daily" | "manual" = "daily", time = "030000"): BackupFile => ({
    name: `finance-${date}-${time}-${kind}.db`,
    kind,
    date,
    createdAt: new Date(),
    size: 1,
  });

  it("keeps 30 days of dailies plus the first of each month for a year", () => {
    const files: BackupFile[] = [];
    for (
      let d = new Date(Date.UTC(2025, 0, 1));
      d <= new Date(Date.UTC(2026, 9, 27));
      d.setUTCDate(d.getUTCDate() + 1)
    ) {
      files.push(file(d.toISOString().slice(0, 10)));
    }
    const doomed = new Set(backupsToPrune(files, "2026-10-27").map((f) => f.date));
    const kept = files.filter((f) => !doomed.has(f.date)).map((f) => f.date);
    expect(kept.filter((d) => d >= "2026-09-27")).toHaveLength(31);
    const monthly = kept.filter((d) => d < "2026-09-27");
    expect(monthly.every((d) => d.endsWith("-01"))).toBe(true);
    expect(monthly[0]).toBe("2025-11-01"); // 12 monthly backups including Oct 2026's
    expect(kept.filter((d) => d.endsWith("-01"))).toHaveLength(12);
  });

  it("keeps the 20 newest manual backups", () => {
    const manual = Array.from({ length: 25 }, (_, i) =>
      file(`2026-10-${String(i + 1).padStart(2, "0")}`, "manual"),
    );
    const doomed = backupsToPrune(manual, "2026-10-27");
    expect(doomed.map((f) => f.date)).toEqual([
      "2026-10-05",
      "2026-10-04",
      "2026-10-03",
      "2026-10-02",
      "2026-10-01",
    ]);
  });
});

describe("upgrade backups", () => {
  it("are taken before pending migrations run on an existing database, and only then", () => {
    // A database created by the previous release: every migration but the last.
    const oldMigrations = path.join(dir, "old-migrations");
    fs.cpSync(MIGRATIONS_DIR, oldMigrations, { recursive: true });
    const journalFile = path.join(oldMigrations, "meta", "_journal.json");
    const journal = JSON.parse(fs.readFileSync(journalFile, "utf8"));
    journal.entries.pop();
    fs.writeFileSync(journalFile, JSON.stringify(journal));
    const file = path.join(dir, "old.db");
    openDatabase(file, { migrationsDir: oldMigrations }).$client.close();

    const taken: string[] = [];
    const open = () =>
      openDatabase(file, {
        beforeMigrate: (sqlite) =>
          taken.push(backupBeforeUpgrade(sqlite, backups(), new Date("2026-10-28T09:00:00"))),
      });
    open().$client.close();
    expect(taken).toEqual(["finance-2026-10-28-090000-upgrade.db"]);
    // The backup is the database as it was before the upgrade.
    const copy = new Database(path.join(backups(), taken[0]), { readonly: true });
    expect(copy.prepare("select count(*) as n from __drizzle_migrations").get()).toEqual({
      n: journal.entries.length,
    });
    copy.close();
    // Up to date now: no more backups.
    open().$client.close();
    expect(taken).toHaveLength(1);
  });

  it("writes a verified single-file snapshot and keeps the newest few", () => {
    const sqlite = db.$client;
    for (let i = 0; i < KEEP_UPGRADE + 2; i++) {
      backupBeforeUpgrade(sqlite, backups(), new Date(`2026-10-${10 + i}T09:00:00`));
    }
    const kept = listBackups(backups());
    expect(kept).toHaveLength(KEEP_UPGRADE);
    expect(kept.every((f) => f.kind === "upgrade")).toBe(true);
    const full = path.join(backups(), kept[0].name);
    expect(verifyBackup(full)).toBe(true);
    expect(fs.statSync(full).mode & 0o777).toBe(0o600);
    expect(fs.readdirSync(backups())).toHaveLength(KEEP_UPGRADE);
  });

  it("aren't taken for a brand-new database", () => {
    const sqlite = new Database(":memory:");
    expect(hasPendingMigrations(sqlite, MIGRATIONS_DIR)).toBe(false);
    sqlite.close();
  });
});
