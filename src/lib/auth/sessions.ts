/**
 * Database-backed sessions. The cookie holds a random 256-bit token; the
 * database stores only its SHA-256, so a leaked database can't be replayed.
 */
import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, lt, ne, or } from "drizzle-orm";
import type { AppDatabase } from "@/db/client";
import { sessions } from "@/db/schema";

export const SESSION_IDLE_MS = 7 * 24 * 60 * 60 * 1000;
export const SESSION_ABSOLUTE_MS = 30 * 24 * 60 * 60 * 1000;
/** Only write last-seen at most this often, to avoid a DB write per request. */
export const SESSION_TOUCH_INTERVAL_MS = 5 * 60 * 1000;

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export interface SessionInfo {
  id: string;
  userId: number;
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
}

export function createSession(
  db: AppDatabase,
  userId: number,
  meta: { userAgent?: string | null; ip?: string | null } = {},
  now = new Date(),
): { token: string; session: SessionInfo } {
  const token = randomBytes(32).toString("base64url");
  const session = {
    id: hashToken(token),
    userId,
    createdAt: now,
    lastSeenAt: now,
    expiresAt: new Date(now.getTime() + SESSION_IDLE_MS),
  };
  db.insert(sessions)
    .values({ ...session, userAgent: meta.userAgent?.slice(0, 300) ?? null, ip: meta.ip ?? null })
    .run();
  return { token, session };
}

/**
 * Look up a session by raw token. Expired sessions (idle or absolute) are deleted.
 * With `touch`, extends the idle window (never past the absolute limit).
 */
export function validateSessionToken(
  db: AppDatabase,
  token: string | undefined | null,
  { now = new Date(), touch = false }: { now?: Date; touch?: boolean } = {},
): SessionInfo | null {
  if (!token || !TOKEN_RE.test(token)) return null;
  const id = hashToken(token);
  const row = db.select().from(sessions).where(eq(sessions.id, id)).get();
  if (!row) return null;

  const t = now.getTime();
  const absoluteEnd = row.createdAt.getTime() + SESSION_ABSOLUTE_MS;
  if (t >= row.expiresAt.getTime() || t >= absoluteEnd) {
    db.delete(sessions).where(eq(sessions.id, id)).run();
    return null;
  }

  const info: SessionInfo = {
    id: row.id,
    userId: row.userId,
    createdAt: row.createdAt,
    lastSeenAt: row.lastSeenAt,
    expiresAt: row.expiresAt,
  };
  if (touch && t - row.lastSeenAt.getTime() >= SESSION_TOUCH_INTERVAL_MS) {
    info.lastSeenAt = now;
    info.expiresAt = new Date(Math.min(t + SESSION_IDLE_MS, absoluteEnd));
    db.update(sessions)
      .set({ lastSeenAt: info.lastSeenAt, expiresAt: info.expiresAt })
      .where(eq(sessions.id, id))
      .run();
  }
  return info;
}

export function revokeSessionByToken(db: AppDatabase, token: string | undefined | null): void {
  if (!token || !TOKEN_RE.test(token)) return;
  db.delete(sessions)
    .where(eq(sessions.id, hashToken(token)))
    .run();
}

export function revokeSessionById(db: AppDatabase, userId: number, id: string): void {
  db.delete(sessions)
    .where(and(eq(sessions.id, id), eq(sessions.userId, userId)))
    .run();
}

/** "Log out everywhere". Optionally keep one session (e.g. after a password change). */
export function revokeAllSessions(db: AppDatabase, userId: number, exceptId?: string): number {
  const where = exceptId
    ? and(eq(sessions.userId, userId), ne(sessions.id, exceptId))
    : eq(sessions.userId, userId);
  return db.delete(sessions).where(where).run().changes;
}

export function listSessions(db: AppDatabase, userId: number) {
  return db
    .select({
      id: sessions.id,
      createdAt: sessions.createdAt,
      lastSeenAt: sessions.lastSeenAt,
      expiresAt: sessions.expiresAt,
      userAgent: sessions.userAgent,
      ip: sessions.ip,
    })
    .from(sessions)
    .where(eq(sessions.userId, userId))
    .orderBy(desc(sessions.lastSeenAt))
    .all();
}

export function pruneExpiredSessions(db: AppDatabase, now = new Date()): number {
  const absoluteCutoff = new Date(now.getTime() - SESSION_ABSOLUTE_MS);
  return db
    .delete(sessions)
    .where(or(lt(sessions.expiresAt, now), lt(sessions.createdAt, absoluteCutoff)))
    .run().changes;
}
