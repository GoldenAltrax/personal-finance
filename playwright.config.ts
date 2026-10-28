/**
 * Browser tests against a production build: `npm run test:e2e`.
 * They use your installed Google Chrome (no browser download) and their own
 * database under data/e2e/, never your real data.
 */
import { defineConfig } from "@playwright/test";
import { E2E_DB, E2E_DIR, E2E_ORIGIN, E2E_PORT } from "./e2e/paths";

export default defineConfig({
  testDir: "e2e",
  // The tests share one account (and one lockout), so they run in order.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: E2E_ORIGIN,
    channel: "chrome",
    trace: "retain-on-failure",
  },
  webServer: {
    command: `tsx e2e/prepare.ts && next start -p ${E2E_PORT}`,
    url: `${E2E_ORIGIN}/robots.txt`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      NODE_ENV: "production",
      DATABASE_PATH: E2E_DB,
      BACKUP_DIR: `${E2E_DIR}/backups`,
      APP_ORIGIN: E2E_ORIGIN,
      FX_AUTO_FETCH: "false",
      TRUST_CLOUDFLARE: "false",
      DEMO_MODE: "false",
      TZ: "Asia/Kolkata",
    },
  },
});
