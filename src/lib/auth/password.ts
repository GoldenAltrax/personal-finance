import { hash, verify, type Options } from "@node-rs/argon2";

// argon2id, 64 MiB, 3 passes: above OWASP's minimum and ~100ms on a modern CPU.
// (`algorithm: 2` is Algorithm.Argon2id; the const enum can't be imported under isolatedModules.)
const ARGON2_OPTIONS: Options = { algorithm: 2, memoryCost: 65536, timeCost: 3, parallelism: 1 };

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 256;

export function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

let dummyHash: Promise<string> | undefined;

/**
 * Hash to verify against when the username doesn't exist, so a wrong username
 * costs the same time as a wrong password and can't be detected by timing.
 */
export function getDummyHash(): Promise<string> {
  dummyHash ??= hashPassword("dummy-password-for-timing-equalisation");
  return dummyHash;
}

/** Returns a reason the password is unacceptable, or null if it's fine. */
export function checkPasswordStrength(password: string): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) return `Use at least ${PASSWORD_MIN_LENGTH} characters.`;
  if (password.length > PASSWORD_MAX_LENGTH) return `Use at most ${PASSWORD_MAX_LENGTH} characters.`;
  if (new Set(password).size < 4) return "Use a less repetitive password.";
  return null;
}
