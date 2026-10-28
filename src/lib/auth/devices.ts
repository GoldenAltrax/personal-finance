/**
 * Trusted devices: browsers that have signed in successfully before.
 *
 * Account lockout protects against password guessing, but it also lets anyone
 * who knows the username lock the owner out. A browser that signed in before
 * carries a device cookie and skips the account lock and the per-network limit,
 * with its own budget of DEVICE_MAX_FAILURES; after that the device is
 * forgotten and the normal limits apply. Like sessions, only the SHA-256 of the
 * token is stored.
 */
import { randomBytes } from "node:crypto";
import { and, eq, lt, sql } from "drizzle-orm";
import type { AppDatabase } from "@/db/client";
import { trustedDevices } from "@/db/schema";
import { hashToken } from "./sessions";

export const DEVICE_MAX_FAILURES = 5;
/** A device that hasn't signed in for this long is forgotten. */
export const DEVICE_TTL_MS = 365 * 24 * 60 * 60 * 1000;

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export type TrustedDevice = typeof trustedDevices.$inferSelect;

/** The live device for this token and user, or null. */
export function findTrustedDevice(
  db: AppDatabase,
  token: string | undefined | null,
  userId: number,
  now = new Date(),
): TrustedDevice | null {
  if (!token || !TOKEN_RE.test(token)) return null;
  const row = db
    .select()
    .from(trustedDevices)
    .where(and(eq(trustedDevices.id, hashToken(token)), eq(trustedDevices.userId, userId)))
    .get();
  if (!row) return null;
  if (row.failedCount >= DEVICE_MAX_FAILURES || now.getTime() - row.lastUsedAt.getTime() > DEVICE_TTL_MS) {
    db.delete(trustedDevices).where(eq(trustedDevices.id, row.id)).run();
    return null;
  }
  return row;
}

/** Count a failed attempt from this device; returns the new count. */
export function recordDeviceFailure(db: AppDatabase, id: string): number {
  return (
    db
      .update(trustedDevices)
      .set({ failedCount: sql`${trustedDevices.failedCount} + 1` })
      .where(eq(trustedDevices.id, id))
      .returning({ n: trustedDevices.failedCount })
      .get()?.n ?? DEVICE_MAX_FAILURES
  );
}

/** After a successful login: refresh the existing device, or trust this browser. Returns the token to store. */
export function trustDevice(
  db: AppDatabase,
  userId: number,
  existing: { token: string; device: TrustedDevice } | null,
  now = new Date(),
): string {
  if (existing) {
    db.update(trustedDevices)
      .set({ failedCount: 0, lastUsedAt: now })
      .where(eq(trustedDevices.id, existing.device.id))
      .run();
    return existing.token;
  }
  const token = randomBytes(32).toString("base64url");
  db.insert(trustedDevices)
    .values({ id: hashToken(token), userId, lastUsedAt: now, createdAt: now })
    .run();
  return token;
}

export function forgetAllDevices(db: AppDatabase, userId: number): number {
  return db.delete(trustedDevices).where(eq(trustedDevices.userId, userId)).run().changes;
}

export function pruneDevices(db: AppDatabase, now = new Date()): number {
  return db
    .delete(trustedDevices)
    .where(lt(trustedDevices.lastUsedAt, new Date(now.getTime() - DEVICE_TTL_MS)))
    .run().changes;
}
