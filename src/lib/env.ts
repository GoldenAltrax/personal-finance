import "server-only";
import { z } from "zod";
import { isSameDatabase } from "./demo/paths";

const boolString = (fallback: "true" | "false" = "false") =>
  z
    .enum(["true", "false"])
    .default(fallback)
    .transform((v) => v === "true");

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_PATH: z.string().min(1).default("./data/finance.db"),
  DEMO_DATABASE_PATH: z.string().min(1).default("./data/demo.db"),
  DEMO_MODE: boolString(),
  BACKUP_DIR: z.string().min(1).default("./backups"),
  APP_ORIGIN: z.url().default("http://localhost:3000"),
  TRUST_CLOUDFLARE: boolString(),
  BASE_CURRENCY: z.enum(["INR", "USD"]).default("INR"),
  // Fetch daily USD→INR reference rates from Frankfurter (ECB). When false, rates are manual only.
  FX_AUTO_FETCH: boolString("true"),
});

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    throw new Error(`Invalid environment configuration:\n${z.prettifyError(result.error)}`);
  }
  if (result.data.DEMO_MODE && isSameDatabase(result.data.DEMO_DATABASE_PATH, result.data.DATABASE_PATH)) {
    // Demo mode must never read or write the real database.
    throw new Error(
      "Invalid environment configuration: DEMO_DATABASE_PATH must be a different file from DATABASE_PATH.",
    );
  }
  return result.data;
}

export const env = parseEnv(process.env);
