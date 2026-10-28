# Security

This app holds one person's complete financial history, so it is built to be closed by default.

## Model

- **One user, no sign-up.** The account is created only with `npm run create-user` (or
  `node scripts/create-user.cjs` in Docker). The password is read from a terminal, never from an
  argument, and hashed with argon2id.
- **Two layers of authentication.**
  1. The proxy (`src/proxy.ts` → `src/lib/security/proxy-handler.ts`) runs on every request except
     immutable build assets. It is deny-by-default: only `/login` and `/robots.txt` are public. It
     checks the session token against the database, not just whether the cookie is there.
     Unauthenticated page requests get a 307 to `/login`; everything else gets 401.
  2. Every page calls `requireSession()`, every server action starts with `await requireSession()`,
     and every API route starts with `requireApiSession()`. A mistake in the proxy therefore can't
     expose data on its own.
- **Sessions:**
  - A random 256-bit token lives in the cookie; only its SHA-256 is stored.
  - The cookie is `HttpOnly`, `SameSite=Strict`, and `Secure` + `__Host-` on https.
  - Sessions expire after 7 days of inactivity and 30 days at most.
  - You can revoke a single session, or log out everywhere.
- **Brute force:**
  - After 5 failures the account locks for 15 minutes, doubling up to 4 hours. Unknown usernames lock
    the same way, so a lock doesn't confirm that a username exists.
  - Each network is limited to 20 failures per 15 minutes. Only Cloudflare's `CF-Connecting-IP` is
    trusted to tell networks apart (`TRUST_CLOUDFLARE=true`). Without it every client shares one
    bucket, because `X-Forwarded-For` can be forged by anyone talking to the app directly.
  - Every attempt is counted _before_ the password is checked, so simultaneous requests can't all
    get past the limits before any of them is counted.
  - **Trusted devices:** a browser that has signed in before carries a device cookie (`HttpOnly`,
    `SameSite=Strict`, `__Host-` on https; only its SHA-256 is stored). It skips the account lock and
    the network limit, so strangers can't lock the owner out, but it gets only 5 failures of its own
    before it's forgotten. Password resets and **Log out everywhere** forget all devices.
- **CSRF:** every non-GET request must carry an `Origin` that exactly matches `APP_ORIGIN`, on top of
  `SameSite=Strict` cookies and Next.js's own server-action origin check.
- **Input handling:**
  - Every input is validated with Zod.
  - All SQL goes through Drizzle with bound parameters. The one `sql.raw` is a constant in the schema.
  - There's no `dangerouslySetInnerHTML`.
  - CSV exports neutralise cells that spreadsheets would run as formulas.
- **Headers:** every response gets
  - a CSP with a per-request nonce and `strict-dynamic`, plus `frame-ancestors 'none'`;
  - `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: no-referrer`, a locked-down
    `Permissions-Policy`, and COOP/CORP;
  - `X-Robots-Tag: noindex` and `Cache-Control: private, no-store`;
  - HSTS and `upgrade-insecure-requests` on https only (on plain http the latter would break the page).
- **Secrets:** only in `.env`, which is git- and docker-ignored. The database, backups and exports are
  ignored too.
- **Data at rest:** backups are `0600` in a `0700` folder. The JSON export never includes users or
  sessions.
- **Outbound traffic:** only the optional daily exchange-rate lookup (`FX_AUTO_FETCH`), which sends a
  date and nothing else. Insights are computed locally.
- **Demo isolation:** demo mode refuses to run if its database resolves to the real one (symlinks
  included), and uses a separate backup folder.

## Auth-bypass review (October 2026)

Done before calling the app finished, against a **production build** (`next build` + `next start`)
and the standalone server the Docker image runs.

### Code review

- [x] **Pages, actions, routes:** listed every page (21), server-action file (14 files, 44 actions)
      and API route (2). Each checks the session as its first statement, except `/login`, `loginAction`
      and `logoutAction`. This is now enforced by tests that parse the source with the TypeScript
      compiler: `src/app/routes-auth.test.ts` and `src/app/server-actions.test.ts`.
  - The earlier regex-based action test could have missed a missing check in a function whose return
    type contains `{`. It was replaced with the compiler-based version, which was mutation-tested:
    removing a check makes it fail.
- [x] **Proxy matcher:** the only paths skipped are `_next/static` and `favicon.ico`.
  - `/_next/image` was previously skipped. Anonymous requests reached the image optimiser, which
    fetched the app's own URLs server-side (it returned 500; nothing leaked). It now requires a
    session and the optimiser is disabled (`images.unoptimized`), since the app doesn't use it.
- [x] **Login redirect:** `next` only allows same-origin relative paths. `//host`, `/\host`, control
      characters, absolute URLs and `/login` are all refused (`src/lib/security/request.test.ts`).
- [x] **Downloads:** `/api/backup` only serves names matching the backup pattern inside `BACKUP_DIR`,
      so path traversal is refused.
- [x] **No dangerous output or queries:** no raw HTML injection and no string-built SQL.
- [x] **Dependencies:** `npm audit --omit=dev` reports 0 vulnerabilities. The remaining dev-only
      findings are an old esbuild inside `drizzle-kit` (a dev-server issue that doesn't apply here) and
      `deepmerge` inside the `shadcn` CLI, which is only used at build time.

### Live probes (all passed)

**Anonymous access**

- Every page returns 307 to `/login`; every API returns 401. No response contained financial data.

**Framework request types**

- RSC (`RSC: 1`), `?_rsc=`, prefetch and router-state requests are all denied.

**Header tricks**

- `x-middleware-subrequest` in the shapes behind CVE-2025-29927, with `middleware`, `proxy` and
  `src/proxy` values: denied.
- `x-forwarded-host`/`-proto`, `x-invoke-path` and `x-now-route-matches`: denied, or just the public
  login page.

**Path tricks**

- `//x`, trailing `/`, case changes and `%`-encoding: denied.
- `..` segments through `/login`, `/api`, `/robots.txt`, `/favicon.ico` and `/_next/static`: denied.
- `;` segments, `%3F` and doubled slashes: denied.
- `/_next/image` with internal URLs: denied.

**Methods**

- HEAD, OPTIONS, PUT, DELETE and PATCH to the API: 401.

**Server-action replay**

- All 42 protected actions were POSTed anonymously, both to a protected page (401 at the proxy) and
  to the public `/login` page, where the action's own `requireSession()` refuses it.
- The database (18 tables) was byte-for-byte identical before and after.

**CSRF**

- Authenticated POSTs with an evil `Origin`, `Origin: null`, or no `Origin`: 403.

**Sessions**

- Forged, malformed, SQL-ish, revoked and expired tokens: 401 or redirect, and the bad cookie is
  cleared.
- A valid session works, as a control.

**Headers**

- The full security header set is present on redirects, 401s, the login page, signed-in pages and
  API downloads. `/robots.txt` disallows everything.

**Errors**

- Unknown routes and bad parameters return plain 404s with no stack traces.

**Limits**

- A 4 MB server-action body is refused (the limit is 3 MB).

**Isolation and deployment**

- Demo mode pointed at the real database fails closed on every request.
- `create-user` runs from the bundled script using only the standalone build's dependencies, and the
  standalone server signs that user in.

### Known and accepted

- **Log noise:** replaying a protected server action through the public `/login` page is refused, but
  Next.js logs an `aborted` message for it. Anonymous traffic can therefore add noise to the logs.
- **Status code:** oversized server-action bodies get a 500 from Next.js rather than a 413. They are
  still rejected.
- **No 2FA in the app** (a deliberate choice). Use Cloudflare Access in front; see the README.

## Second review (28 October 2026)

A full code review after the first one found these, all fixed. Each has a test that fails on the old code.

| Finding                                                                                                                                        | Severity | Fix                                                                |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------ |
| Simultaneous login requests all passed the lockout and network limit before any was counted: 40 parallel guesses were all checked instead of 5 | High     | Attempts are counted before the async password check (`login.ts`)  |
| Anyone knowing the username could lock the owner out for 4 h; the lock message only appeared for real usernames                                | Medium   | Trusted devices; unknown usernames lock identically                |
| The per-network limit read `X-Forwarded-For`, which a client talking to the app directly can forge                                             | Low      | `rateLimitKey()`: Cloudflare's header only, else one shared bucket |
| `shadcn` (a CLI) was a production dependency and brought in a `deepmerge` advisory                                                             | Low      | Moved to devDependencies                                           |
| `upgrade-insecure-requests` was sent on plain-http origins too                                                                                 | Low      | Only on https                                                      |
| CSV export formula protection missed cells starting with spaces before `=`                                                                     | Low      | Leading whitespace is now considered                               |
| A malformed `commitImportAction` argument caused a 500                                                                                         | Low      | The argument's shape is checked                                    |

Other fixes from the same review, not security issues:

- **Time zone:** Docker now sets `TZ` (default `Asia/Kolkata`). Before, "today" was UTC, so month
  locks and recurring dates were off by 5½ hours.
- **Overdue bills:** editing an overdue reminder bill no longer drops the unpaid occurrence.
- **Silent failures:** delete, archive and lock buttons now show their error instead of doing
  nothing. They use a short-lived, non-`HttpOnly` cookie that holds only the user-facing message.
- **Recurring flag:** transactions keep their "recurring" mark when their rule is deleted.
- **Backups:** two backups taken in the same second no longer overwrite each other. A backup is now
  taken automatically before any database migration.
- **Docker:** the app's files in the image are owned by root, and there's a health check.

**Browser tests** (`e2e/`, run with `npm run test:e2e` and in CI) now cover the lockout, trusted
devices, CSRF and the security headers against a production build.

## Re-running the checks

```bash
npm run check      # includes routes-auth.test.ts and server-actions.test.ts
npm run test:e2e   # browser tests against a production build
```

After adding a page, action or route, these tests fail if it doesn't check the session.
