import { beforeEach, describe, expect, it } from "vitest";
import { createTestDb } from "@/test/db";
import type { AppDatabase } from "@/db/client";
import { trustedDevices, users } from "@/db/schema";
import { trustDevice } from "./devices";
import { checkPasswordStrength, verifyPassword } from "./password";
import { createSession, validateSessionToken } from "./sessions";
import { UserSetupError, createOrResetUser, unlockUser, userCount } from "./users";

const PW = "a good long passphrase";
let db: AppDatabase;
beforeEach(() => {
  db = createTestDb();
});

describe("createOrResetUser", () => {
  it("creates the user with an argon2id hash", async () => {
    expect(await createOrResetUser(db, "Me", PW)).toBe("created");
    const row = db.select().from(users).get()!;
    expect(row.username).toBe("me");
    expect(row.passwordHash).toMatch(/^\$argon2id\$v=19\$m=65536,t=3,p=1\$/);
    expect(await verifyPassword(row.passwordHash, PW)).toBe(true);
    expect(await verifyPassword(row.passwordHash, PW + "x")).toBe(false);
  });

  it("resets the password, clears lockout, signs out all sessions and forgets devices", async () => {
    await createOrResetUser(db, "me", PW);
    const user = db.select().from(users).get()!;
    db.update(users)
      .set({ failedLoginCount: 7, lockedUntil: new Date(Date.now() + 1e6) })
      .run();
    const { token } = createSession(db, user.id);
    trustDevice(db, user.id, null);

    expect(await createOrResetUser(db, "me", "another long passphrase")).toBe("reset");
    expect(db.select().from(trustedDevices).all()).toEqual([]);
    expect(db.select().from(users).get()).toMatchObject({ failedLoginCount: 0, lockedUntil: null });
    expect(validateSessionToken(db, token)).toBeNull();
  });

  it("refuses a second user unless --replace", async () => {
    await createOrResetUser(db, "me", PW);
    await expect(createOrResetUser(db, "other", PW)).rejects.toThrow(UserSetupError);
    expect(userCount(db)).toBe(1);
    expect(await createOrResetUser(db, "other", PW, { replace: true })).toBe("replaced");
    expect(userCount(db)).toBe(1);
    expect(db.select().from(users).get()!.username).toBe("other");
  });

  it("rejects weak passwords and bad usernames", async () => {
    await expect(createOrResetUser(db, "me", "short")).rejects.toThrow(/at least 12/);
    await expect(createOrResetUser(db, "me", "aaaaaaaaaaaaaaaa")).rejects.toThrow(/repetitive/);
    await expect(createOrResetUser(db, "a b", PW)).rejects.toThrow(/Username/);
    expect(userCount(db)).toBe(0);
  });

  it("unlocks", async () => {
    expect(unlockUser(db)).toBe(false);
    await createOrResetUser(db, "me", PW);
    db.update(users).set({ failedLoginCount: 9, lockedUntil: new Date() }).run();
    expect(unlockUser(db)).toBe(true);
    expect(db.select().from(users).get()).toMatchObject({ failedLoginCount: 0, lockedUntil: null });
  });
});

describe("checkPasswordStrength", () => {
  it("enforces length bounds", () => {
    expect(checkPasswordStrength("x".repeat(11))).not.toBeNull();
    expect(checkPasswordStrength("abcd".repeat(3))).toBeNull();
    expect(checkPasswordStrength("abcd".repeat(65))).toMatch(/at most/);
  });
});
