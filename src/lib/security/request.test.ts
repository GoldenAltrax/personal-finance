import { describe, expect, it } from "vitest";
import { getClientIp, isAllowedOrigin, isMutation, rateLimitKey, safeNextPath } from "./request";
import { buildCsp, securityHeaders } from "./headers";

describe("safeNextPath (open-redirect protection)", () => {
  it.each([
    ["/transactions", "/transactions"],
    ["/budgets/2026-10?x=1", "/budgets/2026-10?x=1"],
    ["/a/../b", "/b"],
  ])("allows %s", (input, expected) => {
    expect(safeNextPath(input)).toBe(expected);
  });

  it.each([
    null,
    undefined,
    "",
    "transactions",
    "//evil.com",
    "//evil.com/path",
    "/\\evil.com",
    "\\\\evil.com",
    "https://evil.com",
    "javascript:alert(1)",
    "/%0d%0aSet-Cookie:x",
    "/\tevil",
    "/login",
    "/" + "a".repeat(2001),
  ])("rejects %j", (input) => {
    const out = safeNextPath(input);
    expect(out === "/" || out.startsWith("/%0d")).toBe(true);
    expect(out.startsWith("//")).toBe(false);
  });
});

describe("isAllowedOrigin", () => {
  const allowed = ["https://finance.example.com"];
  it("accepts only exact matches", () => {
    expect(isAllowedOrigin("https://finance.example.com", allowed)).toBe(true);
    expect(isAllowedOrigin("https://finance.example.com.evil.com", allowed)).toBe(false);
    expect(isAllowedOrigin("http://finance.example.com", allowed)).toBe(false);
    expect(isAllowedOrigin("null", allowed)).toBe(false);
    expect(isAllowedOrigin(null, allowed)).toBe(false);
  });

  it("classifies methods", () => {
    expect(isMutation("GET")).toBe(false);
    expect(isMutation("head")).toBe(false);
    expect(["POST", "PUT", "PATCH", "DELETE"].every(isMutation)).toBe(true);
  });
});

describe("getClientIp", () => {
  const h = (init: Record<string, string>) => new Headers(init);
  it("trusts CF-Connecting-IP only when configured", () => {
    const headers = h({ "cf-connecting-ip": "203.0.113.5", "x-forwarded-for": "6.6.6.6, 10.0.0.2" });
    expect(getClientIp(headers, true)).toBe("203.0.113.5");
    expect(getClientIp(headers, false)).toBe("10.0.0.2");
  });

  it("uses the last X-Forwarded-For hop, not the client-supplied first one", () => {
    expect(getClientIp(h({ "x-forwarded-for": "1.2.3.4, 127.0.0.1" }), false)).toBe("127.0.0.1");
    expect(getClientIp(h({}), false)).toBe("unknown");
  });
});

describe("rateLimitKey", () => {
  const h = (init: Record<string, string>) => new Headers(init);
  it("uses CF-Connecting-IP behind Cloudflare", () => {
    expect(rateLimitKey(h({ "cf-connecting-ip": "203.0.113.5" }), true)).toBe("203.0.113.5");
    expect(rateLimitKey(h({ "x-forwarded-for": "1.2.3.4" }), true)).toBe("cloudflare-unknown");
  });

  it("ignores forgeable headers otherwise: every client shares one bucket", () => {
    for (const xff of ["1.1.1.1", "2.2.2.2", "3.3.3.3, 4.4.4.4"]) {
      expect(rateLimitKey(h({ "x-forwarded-for": xff, "x-real-ip": xff }), false)).toBe("direct");
    }
  });
});

describe("security headers", () => {
  it("builds a strict nonce-based CSP", () => {
    const csp = buildCsp("abc123", { isDev: false, https: true });
    expect(csp).toContain("script-src 'self' 'nonce-abc123' 'strict-dynamic'");
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("upgrade-insecure-requests");
    expect(buildCsp("n", { isDev: true, https: false })).toContain("'unsafe-eval'");
  });

  it("only upgrades insecure requests when served over https", () => {
    expect(buildCsp("n", { isDev: false, https: false })).not.toContain("upgrade-insecure-requests");
    expect(buildCsp("n", { isDev: true, https: true })).not.toContain("upgrade-insecure-requests");
  });

  it("sends HSTS only over HTTPS", () => {
    expect(securityHeaders({ csp: "x", https: true })["Strict-Transport-Security"]).toBeDefined();
    expect(securityHeaders({ csp: "x", https: false })["Strict-Transport-Security"]).toBeUndefined();
    expect(securityHeaders({ csp: "x", https: false })).toMatchObject({
      "X-Frame-Options": "DENY",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store, max-age=0",
    });
  });
});
