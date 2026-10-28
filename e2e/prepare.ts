/**
 * Fresh database for the browser tests (run by playwright.config.ts before the
 * server starts). Lives under data/e2e/, which is git-ignored and never your
 * real data. Writes a random password to data/e2e/credentials.json.
 */
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { openDatabase } from "../src/db/client";
import { eq } from "drizzle-orm";
import { categories, transactions } from "../src/db/schema";
import { createOrResetUser } from "../src/lib/auth/users";
import { addMonths, todayIso, ymOf } from "../src/lib/dates";
import { saveManualRate } from "../src/lib/fx-rates";
import { addDefaultCategories } from "../src/lib/reference/categories";
import { addDefaultPaymentMethods } from "../src/lib/reference/payment-methods";
import { E2E_DIR, E2E_DB, E2E_USERNAME, LAST_MONTH_NOTE } from "./paths";

async function main() {
  fs.rmSync(E2E_DIR, { recursive: true, force: true });
  fs.mkdirSync(E2E_DIR, { recursive: true });
  const db = openDatabase(E2E_DB);
  const password = randomBytes(18).toString("base64url");
  await createOrResetUser(db, E2E_USERNAME, password);
  addDefaultCategories(db);
  addDefaultPaymentMethods(db);
  const today = todayIso();
  const lastMonth = `${addMonths(ymOf(today), -1)}-15`;
  saveManualRate(db, { date: `${lastMonth.slice(0, 7)}-01`, rate: "95.00" });
  const food = db.select().from(categories).where(eq(categories.kind, "expense")).get();
  db.insert(transactions)
    .values({
      date: lastMonth,
      kind: "expense",
      amountMinor: 450_00,
      currency: "INR",
      fxRateMicro: 95_000_000,
      categoryId: food!.id,
      note: LAST_MONTH_NOTE,
    })
    .run();
  db.$client.close();
  fs.writeFileSync(path.join(E2E_DIR, "credentials.json"), JSON.stringify({ password }), { mode: 0o600 });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
