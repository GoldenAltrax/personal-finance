import { describe, expect, it } from "vitest";
import { parseEnv } from "./env";

describe("parseEnv", () => {
  it("applies safe defaults", () => {
    const env = parseEnv({});
    expect(env.DATABASE_PATH).toBe("./data/finance.db");
    expect(env.TRUST_CLOUDFLARE).toBe(false);
    expect(env.BASE_CURRENCY).toBe("INR");
    expect(env.FX_AUTO_FETCH).toBe(true);
  });

  it("parses boolean flags strictly", () => {
    expect(parseEnv({ TRUST_CLOUDFLARE: "true" }).TRUST_CLOUDFLARE).toBe(true);
    expect(() => parseEnv({ TRUST_CLOUDFLARE: "yes" })).toThrow(/Invalid environment/);
  });

  it("rejects an unsupported currency", () => {
    expect(() => parseEnv({ BASE_CURRENCY: "EUR" })).toThrow(/Invalid environment/);
  });

  it("refuses demo mode pointed at the real database", () => {
    expect(() =>
      parseEnv({ DEMO_MODE: "true", DATABASE_PATH: "./data/x.db", DEMO_DATABASE_PATH: "data/../data/x.db" }),
    ).toThrow(/DEMO_DATABASE_PATH must be a different file/);
    expect(
      parseEnv({ DEMO_MODE: "false", DATABASE_PATH: "./data/x.db", DEMO_DATABASE_PATH: "./data/x.db" })
        .DEMO_MODE,
    ).toBe(false);
    expect(parseEnv({ DEMO_MODE: "true" }).DEMO_MODE).toBe(true);
  });
});
