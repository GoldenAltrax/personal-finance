import { openDatabase, type AppDatabase } from "@/db/client";

/** Fresh in-memory database with all migrations applied. */
export function createTestDb(): AppDatabase {
  return openDatabase(":memory:");
}
