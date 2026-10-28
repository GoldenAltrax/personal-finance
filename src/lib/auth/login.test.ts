import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDb } from "@/test/db";
import type { AppDatabase } from "@/db/client";
import { loginAttempts, trustedDevices, users } from "@/db/schema";
import { ACCOUNT_LOCK_THRESHOLD, IP_MAX_FAILURES, IP_WINDOW_MS, attemptLogin, lockDurationMs } from "./login";
import { getDummyHash, hashPassword } from "./password";
import { validateSessionToken } from "./sessions";

const PASSWORD = "correct horse battery staple";
const MIN = 60 * 1000;
let passwordHash: string;
let db: AppDatabase;
const t0 = new Date("2026-10-01T12:00:00Z");
const at = (ms: number) => new Date(t0.getTime() + ms);

beforeAll(async () => {
  passwordHash = await hashPassword(PASSWORD);
  await getDummyHash();
});

beforeEach(() => {
  db = createTestDb();
  db.insert(users).values({ username: "me", passwordHash }).run();
});

const login = (
  password: string,
  opts: { username?: string; ip?: string; now?: Date; device?: string | null } = {},
) =>
  attemptLogin(
    db,
    { username: opts.username ?? "me", password, ip: opts.ip ?? "1.1.1.1", deviceToken: opts.device },
    opts.now ?? t0,
  );

/** Sign in once to get a trusted-device token. */
async function trustedDevice(now = t0): Promise<string> {
  const result = await login(PASSWORD, { now });
  if (!result.ok) throw new Error("login failed");
  return result.deviceToken;
}

describe("lockDurationMs", () => {
  it("escalates from 15 min to a 4 h cap", () => {
    expect(lockDurationMs(ACCOUNT_LOCK_THRESHOLD - 1)).toBe(0);
    expect(lockDurationMs(5)).toBe(15 * MIN);
    expect(lockDurationMs(6)).toBe(30 * MIN);
    expect(lockDurationMs(9)).toBe(240 * MIN);
    expect(lockDurationMs(50)).toBe(240 * MIN);
  });
});

describe("attemptLogin", () => {
  it("logs in with the right password and returns a valid session", async () => {
    const result = await login(PASSWORD);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(validateSessionToken(db, result.token, { now: t0 })).not.toBeNull();
  });

  it("is case-insensitive on username and trims it", async () => {
    expect((await login(PASSWORD, { username: "  ME " })).ok).toBe(true);
  });

  it("gives the same generic error for unknown user and wrong password", async () => {
    expect(await login("wrong")).toEqual({ ok: false, reason: "invalid" });
    expect(await login(PASSWORD, { username: "someone" })).toEqual({ ok: false, reason: "invalid" });
  });

  it("records every attempt", async () => {
    await login("wrong");
    await login(PASSWORD);
    expect(
      db
        .select()
        .from(loginAttempts)
        .all()
        .map((a) => a.success),
    ).toEqual([false, true]);
  });

  it("locks the account after repeated failures, even for the right password", async () => {
    for (let i = 1; i < ACCOUNT_LOCK_THRESHOLD; i++) {
      expect((await login("wrong", { now: at(i) })).ok).toBe(false);
    }
    const locking = await login("wrong", { now: at(10) });
    expect(locking).toMatchObject({ ok: false, reason: "locked", retryAfterMs: 15 * MIN });

    expect(await login(PASSWORD, { now: at(5 * MIN) })).toMatchObject({ ok: false, reason: "locked" });
    // From a different IP too: the lock is per account.
    expect(await login(PASSWORD, { now: at(5 * MIN), ip: "9.9.9.9" })).toMatchObject({ reason: "locked" });

    // After the lock expires the right password works and resets the counter.
    expect((await login(PASSWORD, { now: at(16 * MIN) })).ok).toBe(true);
    expect(db.select().from(users).get()).toMatchObject({ failedLoginCount: 0, lockedUntil: null });
  });

  it("doubles the lock on each failure after the threshold", async () => {
    for (let i = 0; i < ACCOUNT_LOCK_THRESHOLD; i++) await login("wrong", { now: at(i) });
    const next = await login("wrong", { now: at(16 * MIN) });
    expect(next).toMatchObject({ reason: "locked", retryAfterMs: 30 * MIN });
  });

  it("rate-limits an IP across usernames, then lets it through after the window", async () => {
    for (let i = 0; i < IP_MAX_FAILURES; i++) {
      await login("wrong", { username: `nobody${i}`, now: at(i) });
    }
    expect(await login(PASSWORD, { now: at(IP_MAX_FAILURES) })).toMatchObject({
      ok: false,
      reason: "rate_limited",
    });
    // Other IPs are unaffected.
    expect((await login(PASSWORD, { ip: "2.2.2.2", now: at(IP_MAX_FAILURES) })).ok).toBe(true);
    expect((await login(PASSWORD, { now: at(IP_WINDOW_MS + IP_MAX_FAILURES + 1) })).ok).toBe(true);
  });

  it("records the session's display address separately from the rate-limit key", async () => {
    const result = await attemptLogin(
      db,
      { username: "me", password: PASSWORD, ip: "direct", displayIp: "192.168.1.20" },
      t0,
    );
    expect(result.ok).toBe(true);
    expect(db.select().from(loginAttempts).get()?.ip).toBe("direct");
  });
});

describe("attemptLogin under concurrency", () => {
  const burst = (n: number, correctAt: number | null, opts: { device?: string } = {}) =>
    Promise.all(
      Array.from({ length: n }, (_, i) =>
        login(i === correctAt ? PASSWORD : `wrong-${i}`, { now: at(i), ...opts }),
      ),
    );

  it("stops checking passwords once the lock threshold is reached, even for simultaneous requests", async () => {
    const results = await burst(40, 20);
    expect(results.some((r) => r.ok)).toBe(false);
    expect(results.filter((r) => !r.ok && r.reason === "invalid")).toHaveLength(ACCOUNT_LOCK_THRESHOLD - 1);
    expect(db.select().from(users).get()?.lockedUntil).not.toBeNull();
  });

  it("still lets the right password through if it arrives before the threshold", async () => {
    const results = await burst(40, 2);
    expect(results[2].ok).toBe(true);
  });

  it("applies the per-network limit to simultaneous requests too", async () => {
    const results = await Promise.all(
      Array.from({ length: 60 }, (_, i) => login("wrong", { username: `nobody${i}`, now: at(i) })),
    );
    expect(results.filter((r) => !r.ok && r.reason === "rate_limited")).toHaveLength(60 - IP_MAX_FAILURES);
  });
});

describe("unknown usernames", () => {
  it("lock exactly like the real account, so the lock doesn't reveal which usernames exist", async () => {
    for (const username of ["me", "someone"]) {
      for (let i = 1; i < ACCOUNT_LOCK_THRESHOLD; i++) {
        expect(await login("wrong", { username, ip: username, now: at(i) })).toEqual({
          ok: false,
          reason: "invalid",
        });
      }
      expect(await login("wrong", { username, ip: username, now: at(10) })).toEqual({
        ok: false,
        reason: "locked",
        retryAfterMs: 15 * MIN,
      });
      expect(await login("wrong", { username, ip: username, now: at(5 * MIN) })).toMatchObject({
        reason: "locked",
      });
      expect(await login("wrong", { username, ip: username, now: at(16 * MIN) })).toMatchObject({
        reason: "locked",
        retryAfterMs: 30 * MIN,
      });
    }
  });
});

describe("trusted devices", () => {
  const lockOut = async () => {
    for (let i = 0; i < ACCOUNT_LOCK_THRESHOLD; i++)
      await login("wrong", { ip: "6.6.6.6", now: at(MIN + i) });
    expect(await login(PASSWORD, { now: at(2 * MIN) })).toMatchObject({ reason: "locked" });
  };

  it("are issued on a successful login and reused afterwards", async () => {
    const device = await trustedDevice();
    const again = await login(PASSWORD, { device, now: at(MIN) });
    expect(again).toMatchObject({ ok: true, deviceToken: device });
    expect(db.select().from(trustedDevices).all()).toHaveLength(1);
  });

  it("let the owner in while strangers have locked the account", async () => {
    const device = await trustedDevice();
    await lockOut();
    expect((await login(PASSWORD, { device, now: at(2 * MIN) })).ok).toBe(true);
    // Signing in clears the lock for everyone.
    expect(db.select().from(users).get()).toMatchObject({ failedLoginCount: 0, lockedUntil: null });
  });

  it("skip the per-network limit", async () => {
    const device = await trustedDevice();
    for (let i = 0; i < IP_MAX_FAILURES; i++) await login("wrong", { username: `x${i}`, now: at(MIN + i) });
    expect(await login(PASSWORD, { now: at(2 * MIN) })).toMatchObject({ reason: "rate_limited" });
    expect((await login(PASSWORD, { device, now: at(2 * MIN) })).ok).toBe(true);
  });

  it("are forgotten after their own failure budget, even for simultaneous requests", async () => {
    const device = await trustedDevice();
    await Promise.all(
      Array.from({ length: 20 }, (_, i) => login(`wrong-${i}`, { device, ip: "7.7.7.7", now: at(MIN) })),
    );
    expect(db.select().from(trustedDevices).all()).toEqual([]);
    // Without the device, the normal account lock applies again.
    expect(db.select().from(users).get()?.failedLoginCount).toBeGreaterThan(0);
  });

  it("don't count as trusted for another username or when forged", async () => {
    await trustedDevice();
    await lockOut();
    expect(await login(PASSWORD, { device: "A".repeat(43), now: at(2 * MIN) })).toMatchObject({
      reason: "locked",
    });
  });
});
