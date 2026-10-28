import { beforeEach, describe, expect, it } from "vitest";
import { createTestDb } from "@/test/db";
import type { AppDatabase } from "@/db/client";
import { sessions, users } from "@/db/schema";
import {
  SESSION_ABSOLUTE_MS,
  SESSION_IDLE_MS,
  SESSION_TOUCH_INTERVAL_MS,
  createSession,
  hashToken,
  listSessions,
  pruneExpiredSessions,
  revokeAllSessions,
  revokeSessionById,
  revokeSessionByToken,
  validateSessionToken,
} from "./sessions";

let db: AppDatabase;
let userId: number;
const t0 = new Date("2026-10-01T12:00:00Z");
const at = (ms: number) => new Date(t0.getTime() + ms);
const DAY = 24 * 60 * 60 * 1000;

beforeEach(() => {
  db = createTestDb();
  userId = db.insert(users).values({ username: "me", passwordHash: "x" }).returning().get().id;
});

describe("sessions", () => {
  it("issues a 256-bit token and stores only its hash", () => {
    const { token, session } = createSession(db, userId, {}, t0);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const row = db.select().from(sessions).get()!;
    expect(row.id).toBe(hashToken(token));
    expect(row.id).not.toContain(token);
    expect(session.expiresAt.getTime()).toBe(t0.getTime() + SESSION_IDLE_MS);
  });

  it("issues unique tokens", () => {
    const tokens = new Set(Array.from({ length: 50 }, () => createSession(db, userId, {}, t0).token));
    expect(tokens.size).toBe(50);
  });

  it("validates a live token", () => {
    const { token } = createSession(db, userId, {}, t0);
    expect(validateSessionToken(db, token, { now: at(1000) })?.userId).toBe(userId);
  });

  it.each([undefined, null, "", "short", "a".repeat(43) + "!", "x".repeat(500)])(
    "rejects malformed token %j without a lookup",
    (token) => {
      expect(validateSessionToken(db, token as string)).toBeNull();
    },
  );

  it("rejects an unknown well-formed token", () => {
    expect(validateSessionToken(db, "A".repeat(43))).toBeNull();
  });

  it("expires after the idle timeout and deletes the row", () => {
    const { token } = createSession(db, userId, {}, t0);
    expect(validateSessionToken(db, token, { now: at(SESSION_IDLE_MS) })).toBeNull();
    expect(db.select().from(sessions).all()).toHaveLength(0);
  });

  it("touch extends the idle window, but never past the absolute limit", () => {
    const { token } = createSession(db, userId, {}, t0);
    // Active every 6 days for 5 weeks: idle never trips, absolute limit does.
    let now = 0;
    for (; now < SESSION_ABSOLUTE_MS - 6 * DAY; now += 6 * DAY) {
      expect(validateSessionToken(db, token, { now: at(now), touch: true })).not.toBeNull();
    }
    const last = validateSessionToken(db, token, { now: at(now), touch: true })!;
    expect(last.expiresAt.getTime()).toBeLessThanOrEqual(t0.getTime() + SESSION_ABSOLUTE_MS);
    expect(validateSessionToken(db, token, { now: at(SESSION_ABSOLUTE_MS), touch: true })).toBeNull();
  });

  it("does not write on every request (touch interval)", () => {
    const { token } = createSession(db, userId, {}, t0);
    validateSessionToken(db, token, { now: at(SESSION_TOUCH_INTERVAL_MS - 1), touch: true });
    expect(db.select().from(sessions).get()!.lastSeenAt.getTime()).toBe(t0.getTime());
    validateSessionToken(db, token, { now: at(SESSION_TOUCH_INTERVAL_MS), touch: true });
    expect(db.select().from(sessions).get()!.lastSeenAt.getTime()).toBe(
      at(SESSION_TOUCH_INTERVAL_MS).getTime(),
    );
  });

  it("without touch, never extends", () => {
    const { token } = createSession(db, userId, {}, t0);
    validateSessionToken(db, token, { now: at(DAY) });
    expect(validateSessionToken(db, token, { now: at(SESSION_IDLE_MS) })).toBeNull();
  });

  it("revokes by token, by id (scoped to user) and everywhere", () => {
    const a = createSession(db, userId, {}, t0);
    const b = createSession(db, userId, {}, t0);
    const c = createSession(db, userId, {}, t0);

    revokeSessionByToken(db, a.token);
    expect(validateSessionToken(db, a.token, { now: t0 })).toBeNull();

    revokeSessionById(db, userId + 1, b.session.id); // wrong user: no effect
    expect(validateSessionToken(db, b.token, { now: t0 })).not.toBeNull();

    expect(revokeAllSessions(db, userId, c.session.id)).toBe(1);
    expect(listSessions(db, userId).map((s) => s.id)).toEqual([c.session.id]);
    expect(revokeAllSessions(db, userId)).toBe(1);
    expect(validateSessionToken(db, c.token, { now: t0 })).toBeNull();
  });

  it("prunes expired sessions", () => {
    createSession(db, userId, {}, t0);
    const fresh = createSession(db, userId, {}, at(SESSION_IDLE_MS));
    expect(pruneExpiredSessions(db, at(SESSION_IDLE_MS + 1))).toBe(1);
    expect(validateSessionToken(db, fresh.token, { now: at(SESSION_IDLE_MS + 1) })).not.toBeNull();
  });
});
