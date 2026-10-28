import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { expect, test, type Page } from "@playwright/test";
import { E2E_DB, E2E_DIR, E2E_ORIGIN, E2E_USERNAME, LAST_MONTH_NOTE } from "./paths";

const password = () =>
  (JSON.parse(fs.readFileSync(path.join(E2E_DIR, "credentials.json"), "utf8")) as { password: string })
    .password;

async function signIn(page: Page, pw = password()) {
  await page.goto("/login");
  await page.getByLabel("Username").fill(E2E_USERNAME);
  await page.getByLabel("Password").fill(pw);
  await page.getByRole("button", { name: "Sign in" }).click();
}

/** Sign in with the right password and wait until it's done. */
async function signedIn(page: Page) {
  await signIn(page);
  await expect(page).not.toHaveURL(/\/login/);
}

/**
 * Press N to open the add dialog. Right after a page load the shortcut may not be wired up yet
 * (the page is still hydrating), so keep trying; a press while the dialog is open is ignored.
 */
async function openAddDialog(page: Page) {
  const heading = page.getByRole("dialog").getByRole("heading", { name: "Add transaction" });
  await expect(async () => {
    await page.keyboard.press("n");
    await expect(heading).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  return page.getByRole("dialog");
}

/** An alert with this text (Next.js keeps an empty role="alert" route announcer on every page). */
const alertWith = (page: Page, text: string) => page.getByRole("alert").filter({ hasText: text });

const lastMonth = () => {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

/** Writes straight to the test database, e.g. to change something behind an open page. */
function sql(statement: string, ...params: unknown[]) {
  const db = new Database(E2E_DB);
  try {
    db.prepare(statement).run(...params);
  } finally {
    db.close();
  }
}

test.describe.configure({ mode: "serial" });

test("anonymous visitors are sent to the login page", async ({ page }) => {
  await page.goto("/transactions");
  await expect(page).toHaveURL(/\/login\?next=%2Ftransactions/);
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
});

test("a wrong password is refused, the right one signs in and trusts the device", async ({
  page,
  context,
}) => {
  await signIn(page, "definitely not it");
  await expect(alertWith(page, "Incorrect username or password.")).toBeVisible();
  await signedIn(page);
  await expect(page).toHaveURL(`${E2E_ORIGIN}/`);
  const names = (await context.cookies()).map((c) => c.name);
  expect(names).toEqual(expect.arrayContaining(["finance_session", "finance_device"]));
});

test("adding a transaction from the keyboard", async ({ page }) => {
  await signedIn(page);
  await page.goto("/transactions");
  const dialog = await openAddDialog(page);
  await dialog.getByLabel("Amount").fill("249.50");
  await dialog.getByLabel("Category").selectOption({ index: 1 });
  await dialog.getByLabel("Note").fill("E2E coffee");
  await dialog.getByRole("button", { name: "Add" }).click();
  await expect(dialog.getByRole("status")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText("E2E coffee")).toBeVisible();
});

test("a failed submit keeps the chosen type and category (form-reset regression)", async ({ page }) => {
  await signedIn(page);
  await page.goto("/transactions");
  const dialog = await openAddDialog(page);
  await dialog.getByText("income", { exact: true }).click();
  const category = dialog.getByLabel("Category");
  await category.selectOption({ index: 1 });
  const chosen = await category.inputValue();
  await dialog.getByLabel("Amount").fill("abc");
  await dialog.getByRole("button", { name: "Add" }).click();
  await expect(alertWith(page, "amount")).toBeVisible();
  // What's on screen is still what gets sent.
  await expect(dialog.getByRole("radio", { name: "income" })).toBeChecked();
  await expect(category).toHaveValue(chosen);
  await dialog.getByLabel("Amount").fill("1000");
  await dialog.getByLabel("Note").fill("E2E refund");
  await dialog.getByRole("button", { name: "Add" }).click();
  await expect(dialog.getByRole("status")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: /E2E refund.*\+₹1,000\.00/ })).toBeVisible();
});

test("an action that fails behind the scenes says why instead of doing nothing", async ({ page }) => {
  const ym = lastMonth();
  sql("insert into months (ym, unlocked) values (?, 1) on conflict (ym) do update set unlocked = 1", ym);
  await signedIn(page);
  await page.goto(`/transactions?month=${ym}`);
  await page.getByText(LAST_MONTH_NOTE).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Edit transaction" })).toBeVisible();
  // The month gets locked again while the dialog is open (another tab, say).
  sql("update months set unlocked = 0 where ym = ?", ym);
  await dialog.getByRole("button", { name: "Delete" }).click();
  await dialog.getByRole("button", { name: "Click again to confirm" }).click();
  await expect(alertWith(page, "is locked")).toBeVisible();
  // Shown once: gone after the next page load.
  await page.reload();
  await expect(alertWith(page, "is locked")).toHaveCount(0);
  await expect(page.getByText(LAST_MONTH_NOTE)).toBeVisible();
});

test("security headers and CSRF protection", async ({ page, request }) => {
  const res = await request.get("/login");
  const headers = res.headers();
  expect(headers["content-security-policy"]).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
  // Plain http here, so no forced upgrade to https.
  expect(headers["content-security-policy"]).not.toContain("upgrade-insecure-requests");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["cache-control"]).toContain("no-store");

  await signedIn(page);
  const cookie = (await page.context().cookies()).find((c) => c.name === "finance_session")!;
  const forged = await request.post("/transactions", {
    headers: { origin: "https://evil.example", cookie: `finance_session=${cookie.value}` },
    data: "x",
  });
  expect(forged.status()).toBe(403);
});

test("importing a bank CSV, and re-importing it adds nothing", async ({ page }) => {
  await signedIn(page);
  await page.goto("/data/import");
  await page.locator("input[type=file]").setInputFiles({
    name: "statement.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "Date,Description,Amount\n05/01/2026,E2E Swiggy order,-350.00\n06/01/2026,E2E Salary,50000\n",
    ),
  });
  await expect(page.getByText("2 rows found.")).toBeVisible();
  await expect(page.getByRole("cell", { name: "E2E Swiggy order" })).toBeVisible();
  await page.getByRole("button", { name: "Check all 2 rows" }).click();
  await page.getByRole("button", { name: "Import 2 transactions" }).click();
  await expect(page.getByText("Added 2 transactions")).toBeVisible();

  // Importing the same file again adds nothing.
  await page.goto("/data/import");
  await page.locator("input[type=file]").setInputFiles({
    name: "statement.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "Date,Description,Amount\n05/01/2026,E2E Swiggy order,-350.00\n06/01/2026,E2E Salary,50000\n",
    ),
  });
  await page.getByRole("button", { name: "Check all 2 rows" }).click();
  await expect(page.getByText("2 already imported")).toBeVisible();
  await expect(page.getByRole("button", { name: "Import 0 transactions" })).toBeDisabled();
});

// Last: it leaves the account locked for strangers.
test("strangers can lock the account, but not out of a trusted device", async ({ page, browser }) => {
  await signedIn(page);
  await page.getByRole("complementary").getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/login/);

  const stranger = await browser.newPage();
  for (let i = 0; i < 5; i++) await signIn(stranger, `guess-${i}`);
  await expect(alertWith(stranger, "Too many failed attempts")).toBeVisible();
  // Even the right password is refused from a new browser while locked.
  await signIn(stranger);
  await expect(alertWith(stranger, "Too many failed attempts")).toBeVisible();
  await stranger.close();

  // The owner's browser has signed in before, so it still can.
  await signedIn(page);
  await expect(page).toHaveURL(`${E2E_ORIGIN}/`);
});
