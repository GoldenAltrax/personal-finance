/**
 * Fill the demo database with twelve months of sample data and a demo login.
 * Never touches the real database.
 *
 *   npm run seed:demo              # fill an empty demo database
 *   npm run seed:demo -- --reset   # delete the demo database first, then fill it
 *   npm run dev:demo               # run the app against it
 *
 * The demo user is "demo". Its password is DEMO_PASSWORD if set, otherwise a
 * random one printed once below.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { openDatabase } from "../src/db/client";
import { createOrResetUser, getSoleUser } from "../src/lib/auth/users";
import { todayIso } from "../src/lib/dates";
import { DemoSeedError, generateDemoData, seedDemoData } from "../src/lib/demo/demo-data";
import { isSameDatabase } from "../src/lib/demo/paths";

const demoFile = path.resolve(process.env.DEMO_DATABASE_PATH ?? "./data/demo.db");
const realFile = path.resolve(process.env.DATABASE_PATH ?? "./data/finance.db");

async function main() {
  if (isSameDatabase(demoFile, realFile)) {
    throw new DemoSeedError(
      `DEMO_DATABASE_PATH and DATABASE_PATH both point at ${realFile}. Give the demo its own file.`,
    );
  }
  if (process.argv.includes("--reset")) {
    for (const suffix of ["", "-wal", "-shm", "-journal"]) fs.rmSync(demoFile + suffix, { force: true });
    console.log(`Deleted ${demoFile}`);
  }

  fs.mkdirSync(path.dirname(demoFile), { recursive: true });
  const db = openDatabase(demoFile);
  const counts = seedDemoData(db, generateDemoData({ today: todayIso() }));
  console.log(
    `Seeded ${demoFile}: ${counts.transactions} transactions, ${counts.budgets} budgets, ${counts.recurring} recurring items, ${counts.goals} savings goals, ${counts.accounts} net worth accounts, ${counts.rates} exchange rates.`,
  );

  if (!getSoleUser(db)) {
    const password = process.env.DEMO_PASSWORD || crypto.randomBytes(12).toString("base64url");
    await createOrResetUser(db, "demo", password);
    console.log(`\nDemo login  username: demo  password: ${password}`);
    if (!process.env.DEMO_PASSWORD)
      console.log("(Random password, shown only once. Set DEMO_PASSWORD to choose one.)");
  }
  db.$client.close();
  console.log("\nStart the app on the demo data with: npm run dev:demo");
}

main().catch((err) => {
  if (err instanceof DemoSeedError) {
    console.error(`Error: ${err.message}`);
    if (err.message.includes("already has data"))
      console.error("Run `npm run seed:demo -- --reset` to start over.");
  } else {
    console.error(err);
  }
  process.exit(1);
});
