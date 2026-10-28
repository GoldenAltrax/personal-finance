import path from "node:path";

/** Everything the browser tests write lives here (git-ignored via /data/). */
export const E2E_DIR = path.resolve("data/e2e");
export const E2E_DB = path.join(E2E_DIR, "finance.db");
export const E2E_PORT = 3100;
export const E2E_ORIGIN = `http://localhost:${E2E_PORT}`;
export const E2E_USERNAME = "e2e";
/** A transaction prepare.ts puts in last month, which is locked. */
export const LAST_MONTH_NOTE = "Last month's groceries";
