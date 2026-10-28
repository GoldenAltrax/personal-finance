import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { config } from "@/proxy";
import { handleRequest, type ProxyDeps } from "./proxy-handler";

const ORIGIN = "https://finance.example.com";
const COOKIE = "__Host-finance_session";
const GOOD = "G".repeat(43);

function deps(overrides: Partial<ProxyDeps> = {}): ProxyDeps {
  return {
    appOrigin: ORIGIN,
    isDev: false,
    https: true,
    cookieName: COOKIE,
    validateSession: vi.fn((token: string) => token === GOOD),
    ...overrides,
  };
}

function req(
  path: string,
  init: { method?: string; token?: string; origin?: string; headers?: Record<string, string> } = {},
) {
  const headers = new Headers(init.headers);
  if (init.token) headers.set("cookie", `${COOKIE}=${init.token}`);
  if (init.origin) headers.set("origin", init.origin);
  return new NextRequest(new URL(path, ORIGIN), { method: init.method ?? "GET", headers });
}

const isNext = (res: Response) => res.headers.get("x-middleware-next") === "1";

describe("proxy: authentication", () => {
  it.each([
    "/",
    "/transactions",
    "/settings/security",
    "/budgets/2026-10",
    "/LOGIN",
    "/login/",
    "/robots.txt/x",
  ])("redirects anonymous GET %s to /login", (path) => {
    const res = handleRequest(req(path), deps());
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get("location")!).pathname).toBe("/login");
  });

  it("remembers where you were going", () => {
    const res = handleRequest(req("/transactions?q=rent"), deps());
    expect(new URL(res.headers.get("location")!).searchParams.get("next")).toBe("/transactions?q=rent");
  });

  it("returns 401 JSON for anonymous API calls", async () => {
    const res = handleRequest(req("/api/export"), deps());
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "unauthorized" });
  });

  it("returns 401 for anonymous server-action POSTs (no redirect dance)", () => {
    const res = handleRequest(req("/", { method: "POST", origin: ORIGIN }), deps());
    expect(res.status).toBe(401);
  });

  it("rejects invalid or forged cookies and clears them", () => {
    const res = handleRequest(req("/", { token: "B".repeat(43) }), deps());
    expect(res.status).toBe(307);
    expect(res.headers.get("set-cookie")).toMatch(new RegExp(`${COOKIE}=;`));
  });

  it("ignores headers that try to claim auth", () => {
    const res = handleRequest(
      req("/", {
        headers: {
          "x-middleware-subrequest": "proxy:proxy:proxy",
          authorization: "Bearer x",
          "x-user-id": "1",
        },
      }),
      deps(),
    );
    expect(res.status).toBe(307);
  });

  it("lets a valid session through and validates it", () => {
    const d = deps();
    const res = handleRequest(req("/transactions", { token: GOOD }), d);
    expect(isNext(res)).toBe(true);
    expect(d.validateSession).toHaveBeenCalledWith(GOOD);
  });

  it("serves /login and /robots.txt anonymously", () => {
    expect(isNext(handleRequest(req("/login"), deps()))).toBe(true);
    expect(isNext(handleRequest(req("/robots.txt"), deps()))).toBe(true);
  });

  it("sends signed-in users away from /login", () => {
    const res = handleRequest(req("/login", { token: GOOD }), deps());
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get("location")!).pathname).toBe("/");
  });
});

describe("proxy: CSRF", () => {
  it.each(["POST", "PUT", "PATCH", "DELETE"])(
    "blocks %s without an Origin header, even when signed in",
    (method) => {
      expect(handleRequest(req("/", { method, token: GOOD }), deps()).status).toBe(403);
    },
  );

  it("blocks cross-site and look-alike origins", () => {
    for (const origin of [
      "https://evil.com",
      "https://finance.example.com.evil.com",
      "http://finance.example.com",
      "null",
    ]) {
      expect(handleRequest(req("/", { method: "POST", token: GOOD, origin }), deps()).status).toBe(403);
    }
  });

  it("blocks cross-site login attempts (login CSRF)", () => {
    expect(handleRequest(req("/login", { method: "POST", origin: "https://evil.com" }), deps()).status).toBe(
      403,
    );
  });

  it("allows same-origin mutations", () => {
    expect(isNext(handleRequest(req("/", { method: "POST", token: GOOD, origin: ORIGIN }), deps()))).toBe(
      true,
    );
    expect(isNext(handleRequest(req("/login", { method: "POST", origin: ORIGIN }), deps()))).toBe(true);
  });
});

describe("proxy: headers", () => {
  it("sets security headers and a fresh nonce on every response type", () => {
    const responses = [
      handleRequest(req("/", { token: GOOD }), deps()),
      handleRequest(req("/"), deps()),
      handleRequest(req("/api/x"), deps()),
      handleRequest(req("/", { method: "POST" }), deps()),
    ];
    for (const res of responses) {
      expect(res.headers.get("content-security-policy")).toMatch(/'nonce-[A-Za-z0-9+/=]+'/);
      expect(res.headers.get("x-frame-options")).toBe("DENY");
      expect(res.headers.get("strict-transport-security")).toContain("max-age=");
      expect(res.headers.get("cache-control")).toContain("no-store");
    }
    const nonces = responses.map(
      (r) => /'nonce-([^']+)'/.exec(r.headers.get("content-security-policy")!)![1],
    );
    expect(new Set(nonces).size).toBe(nonces.length);
  });

  it("forwards the nonce to the renderer via request headers", () => {
    const res = handleRequest(req("/", { token: GOOD }), deps());
    const csp = res.headers.get("content-security-policy")!;
    const nonce = /'nonce-([^']+)'/.exec(csp)![1];
    expect(res.headers.get("x-middleware-request-x-nonce")).toBe(nonce);
  });
});

describe("proxy: matcher coverage", () => {
  it.each([
    "/",
    "/login",
    "/robots.txt",
    "/api/export",
    "/transactions",
    "/settings/security",
    "/sitemap.xml",
    "/secret.json",
    // The image optimiser fetches URLs server-side; it's unused here and must need a session.
    "/_next/image?url=x",
  ])("runs on %s", (url) => {
    expect(unstable_doesMiddlewareMatch({ config, url })).toBe(true);
  });

  it("runs on prefetch and RSC requests (they carry page data)", () => {
    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: "/transactions",
        headers: { "next-router-prefetch": "1", rsc: "1" },
      }),
    ).toBe(true);
  });

  it.each(["/_next/static/chunks/app.js", "/favicon.ico"])("skips static asset %s", (url) => {
    expect(unstable_doesMiddlewareMatch({ config, url })).toBe(false);
  });
});
