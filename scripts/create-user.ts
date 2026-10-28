/**
 * Create the app's single user, or reset its password. There is no web sign-up.
 *
 *   npm run create-user                    # prompts for username + password
 *   npm run create-user -- --unlock        # clear a login lockout
 *   npm run create-user -- --replace       # delete the existing user and create a new one
 *   npm run create-user -- --demo          # target the demo database
 *
 * Resetting the password also signs out every session.
 */
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { openDatabase } from "../src/db/client";
import { UserSetupError, createOrResetUser, getSoleUser, unlockUser } from "../src/lib/auth/users";
import { PASSWORD_MIN_LENGTH } from "../src/lib/auth/password";

const args = new Set(process.argv.slice(2));
const demo = args.has("--demo");
const file = path.resolve(
  (demo ? process.env.DEMO_DATABASE_PATH : process.env.DATABASE_PATH) ??
    (demo ? "./data/demo.db" : "./data/finance.db"),
);

function ask(question: string, { hidden = false } = {}): Promise<string> {
  if (!process.stdin.isTTY) {
    throw new UserSetupError(
      "Run this in an interactive terminal (passwords are never read from arguments).",
    );
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  if (hidden) {
    // Echo nothing while the password is typed.
    const out = rl as unknown as { _writeToOutput: (s: string) => void };
    out._writeToOutput = (s: string) => {
      if (s.startsWith(question)) process.stdout.write(question);
    };
  }
  return new Promise((resolve) =>
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write("\n");
      resolve(answer);
    }),
  );
}

async function main() {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = openDatabase(file);
  console.log(`Database: ${file}`);

  if (args.has("--unlock")) {
    console.log(unlockUser(db) ? "Lockout cleared." : "No user exists yet.");
    return;
  }

  const existing = getSoleUser(db);
  if (existing)
    console.log(`Existing user: ${existing.username} (entering the same name resets its password)`);

  const username =
    (await ask(`Username${existing ? ` [${existing.username}]` : ""}: `)).trim() || existing?.username;
  if (!username) throw new UserSetupError("A username is required.");
  const password = await ask(`Password (min ${PASSWORD_MIN_LENGTH} chars): `, { hidden: true });
  const confirm = await ask("Confirm password: ", { hidden: true });
  if (password !== confirm) throw new UserSetupError("Passwords don't match.");

  const outcome = await createOrResetUser(db, username, password, { replace: args.has("--replace") });
  const messages = {
    created: `Created user "${username.toLowerCase()}".`,
    reset: "Password updated. All sessions were signed out.",
    replaced: `Replaced the previous user with "${username.toLowerCase()}".`,
  };
  console.log(messages[outcome]);
  db.$client.close();
}

main().catch((err) => {
  console.error(err instanceof UserSetupError ? `Error: ${err.message}` : err);
  process.exit(1);
});
