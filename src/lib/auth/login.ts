/**
 * Login with brute-force protection:
 * - Per account: 5 consecutive failures lock the account for 15 min, doubling
 *   with each further failure up to 4 h. A successful login resets the count.
 *   Unknown usernames lock the same way, so the lock doesn't reveal which exist.
 * - Per network: 20 failures within 15 min block that network for the rest of the window.
 * - A trusted device (one that signed in before) skips both, with its own
 *   failure budget; see devices.ts. Strangers therefore can't lock the owner out.
 * Unknown usernames take the same time as wrong passwords (dummy hash).
 *
 * Everything before the password check is synchronous, and each attempt is
 * counted as a failure *before* the slow, async check (and turned into a
 * success after it). So concurrent requests can't all slip past the limits
 * before any of them is counted.
 */
import { and, asc, count, eq, gte, lt, sql } from "drizzle-orm";
import type { AppDatabase } from "@/db/client";
import { loginAttempts, users } from "@/db/schema";
import { findTrustedDevice, pruneDevices, recordDeviceFailure, trustDevice } from "./devices";
import { getDummyHash, verifyPassword } from "./password";
import { createSession, pruneExpiredSessions } from "./sessions";

export const ACCOUNT_LOCK_THRESHOLD = 5;
const BASE_LOCK_MS = 15 * 60 * 1000;
const MAX_LOCK_DOUBLINGS = 4; // 15m → 30m → 1h → 2h → 4h
export const IP_WINDOW_MS = 15 * 60 * 1000;
export const IP_MAX_FAILURES = 20;
const ATTEMPT_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

/** Lock duration after `failures` consecutive failed logins. */
export function lockDurationMs(failures: number): number {
  if (failures < ACCOUNT_LOCK_THRESHOLD) return 0;
  return BASE_LOCK_MS * 2 ** Math.min(failures - ACCOUNT_LOCK_THRESHOLD, MAX_LOCK_DOUBLINGS);
}

export const normalizeUsername = (u: string) => u.trim().toLowerCase();

export type LoginResult =
  | { ok: true; token: string; expiresAt: Date; deviceToken: string }
  | { ok: false; reason: "invalid" | "locked" | "rate_limited"; retryAfterMs?: number };

export interface LoginInput {
  username: string;
  password: string;
  /** Rate-limit key for the client's network (see rateLimitKey in lib/security/request). */
  ip: string;
  /** Address shown on the Sessions page; defaults to `ip`. */
  displayIp?: string | null;
  userAgent?: string | null;
  /** The browser's trusted-device cookie, if any. */
  deviceToken?: string | null;
}

/** How far back failed attempts on an unknown username are replayed to work out its lock. */
const UNKNOWN_USER_LOOKBACK_MS = 24 * 60 * 60 * 1000;

/**
 * Lock state of a username that doesn't exist, replayed from its recorded failures
 * with the same rules a real account follows. Returns the failure count and lock end.
 */
function unknownUserLock(
  db: AppDatabase,
  username: string,
  now: Date,
): { failures: number; lockedUntil: number } {
  const rows = db
    .select({ at: loginAttempts.createdAt })
    .from(loginAttempts)
    .where(
      and(
        eq(loginAttempts.username, username),
        eq(loginAttempts.success, false),
        gte(loginAttempts.createdAt, new Date(now.getTime() - UNKNOWN_USER_LOOKBACK_MS)),
      ),
    )
    .orderBy(asc(loginAttempts.createdAt), asc(loginAttempts.id))
    .all();
  let failures = 0;
  let lockedUntil = 0;
  for (const { at } of rows) {
    if (at.getTime() < lockedUntil) continue; // attempts during a lock don't count, as for real accounts
    failures++;
    const ms = lockDurationMs(failures);
    if (ms > 0) lockedUntil = at.getTime() + ms;
  }
  return { failures, lockedUntil };
}

export async function attemptLogin(
  db: AppDatabase,
  input: LoginInput,
  now = new Date(),
): Promise<LoginResult> {
  const username = normalizeUsername(input.username);
  const t = now.getTime();

  const user = db.select().from(users).where(eq(users.username, username)).get();
  const device = user ? findTrustedDevice(db, input.deviceToken, user.id, now) : null;

  if (!device) {
    const [{ failures }] = db
      .select({ failures: count() })
      .from(loginAttempts)
      .where(
        and(
          eq(loginAttempts.ip, input.ip),
          eq(loginAttempts.success, false),
          gte(loginAttempts.createdAt, new Date(t - IP_WINDOW_MS)),
        ),
      )
      .all();
    if (failures >= IP_MAX_FAILURES) {
      return { ok: false, reason: "rate_limited", retryAfterMs: IP_WINDOW_MS };
    }
  }

  // Worked out before this attempt is recorded, so the replay doesn't include it.
  const unknown = user ? null : unknownUserLock(db, username, now);

  // Count this attempt as a failure now; it becomes a success below if the password is right.
  const attemptId = db
    .insert(loginAttempts)
    .values({ ip: input.ip, username, success: false, createdAt: now })
    .returning({ id: loginAttempts.id })
    .get().id;

  /** Already locked: the password isn't even checked. */
  let lockedFor = 0;
  /** This attempt reached the threshold: reported if the password turns out wrong. */
  let lockingFor = 0;
  if (device) {
    recordDeviceFailure(db, device.id);
  } else if (user) {
    if (user.lockedUntil && user.lockedUntil.getTime() > t) {
      lockedFor = user.lockedUntil.getTime() - t;
    } else {
      const { failures } = db
        .update(users)
        .set({ failedLoginCount: sql`${users.failedLoginCount} + 1` })
        .where(eq(users.id, user.id))
        .returning({ failures: users.failedLoginCount })
        .get();
      lockingFor = lockDurationMs(failures);
      if (lockingFor > 0) {
        db.update(users)
          .set({ lockedUntil: new Date(t + lockingFor) })
          .where(eq(users.id, user.id))
          .run();
      }
    }
  } else if (unknown) {
    if (unknown.lockedUntil > t) lockedFor = unknown.lockedUntil - t;
    else lockingFor = lockDurationMs(unknown.failures + 1);
  }

  if (lockedFor > 0) {
    // Same cost as a real check, so a lock can't be told apart by timing.
    await getDummyHash().then((h) => verifyPassword(h, input.password));
    return { ok: false, reason: "locked", retryAfterMs: lockedFor };
  }

  const passwordOk = await verifyPassword(user?.passwordHash ?? (await getDummyHash()), input.password);
  if (!passwordOk || !user) {
    return lockingFor > 0
      ? { ok: false, reason: "locked", retryAfterMs: lockingFor }
      : { ok: false, reason: "invalid" };
  }

  db.update(loginAttempts).set({ success: true }).where(eq(loginAttempts.id, attemptId)).run();
  db.update(users).set({ failedLoginCount: 0, lockedUntil: null }).where(eq(users.id, user.id)).run();
  const deviceToken = trustDevice(
    db,
    user.id,
    device && input.deviceToken ? { token: input.deviceToken, device } : null,
    now,
  );
  const { token, session } = createSession(
    db,
    user.id,
    { userAgent: input.userAgent, ip: input.displayIp ?? input.ip },
    now,
  );

  // Housekeeping on the (rare) successful login.
  pruneExpiredSessions(db, now);
  pruneDevices(db, now);
  db.delete(loginAttempts)
    .where(lt(loginAttempts.createdAt, new Date(t - ATTEMPT_RETENTION_MS)))
    .run();

  return { ok: true, token, expiresAt: session.expiresAt, deviceToken };
}
