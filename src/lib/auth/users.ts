/** User management used by the `create-user` CLI. There is deliberately no web sign-up. */
import { count, eq } from "drizzle-orm";
import type { AppDatabase } from "@/db/client";
import { users } from "@/db/schema";
import { normalizeUsername } from "./login";
import { checkPasswordStrength, hashPassword } from "./password";
import { forgetAllDevices } from "./devices";
import { revokeAllSessions } from "./sessions";

const USERNAME_RE = /^[a-z0-9._-]{2,32}$/;

export class UserSetupError extends Error {}

export function getSoleUser(db: AppDatabase) {
  return db.select({ id: users.id, username: users.username }).from(users).get();
}

export function userCount(db: AppDatabase): number {
  return db.select({ n: count() }).from(users).get()?.n ?? 0;
}

/**
 * Create the single user, or reset the password of the existing one (which
 * also clears any lockout, signs out every session and forgets trusted devices). Refuses to create a
 * second user unless `replace` is set, which deletes the existing one.
 */
export async function createOrResetUser(
  db: AppDatabase,
  rawUsername: string,
  password: string,
  { replace = false }: { replace?: boolean } = {},
): Promise<"created" | "reset" | "replaced"> {
  const username = normalizeUsername(rawUsername);
  if (!USERNAME_RE.test(username)) {
    throw new UserSetupError("Username must be 2–32 characters: letters, digits, dot, dash, underscore.");
  }
  const weak = checkPasswordStrength(password);
  if (weak) throw new UserSetupError(weak);

  const passwordHash = await hashPassword(password);
  const existing = getSoleUser(db);

  if (existing && existing.username === username) {
    db.update(users)
      .set({ passwordHash, failedLoginCount: 0, lockedUntil: null })
      .where(eq(users.id, existing.id))
      .run();
    revokeAllSessions(db, existing.id);
    forgetAllDevices(db, existing.id);
    return "reset";
  }
  if (existing && !replace) {
    throw new UserSetupError(
      `A user ("${existing.username}") already exists. This app is single-user; pass --replace to delete it and create "${username}".`,
    );
  }
  return db.transaction((tx) => {
    if (existing) tx.delete(users).run();
    tx.insert(users).values({ username, passwordHash }).run();
    return existing ? "replaced" : "created";
  });
}

export function unlockUser(db: AppDatabase): boolean {
  return db.update(users).set({ failedLoginCount: 0, lockedUntil: null }).run().changes > 0;
}
