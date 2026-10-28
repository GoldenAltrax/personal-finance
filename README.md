# Finance

A private, single-user personal finance app for one person, in INR and USD. It runs on your own
server, with no sign-up page and no third-party services.

- **Transactions:** fast keyboard entry (press <kbd>N</kbd>), search and filters, tags, payment methods.
  Every amount is shown in both ₹ and $ at that day's exchange rate.
- **Budgets:** monthly limits per category, with one-click "copy last month". They turn amber at 80%
  and red when you're over, and show how you're pacing through the month.
- **Dashboard:** income, spending, budget remaining and savings rate. Also a 12-month trend, a
  spending donut, a daily pace chart, month-over-month changes and upcoming bills.
- **History:** a year view that doubles as a month picker, and a yearly summary. Past months are
  read-only unless you unlock them.
- **Recurring transactions and bills:** fixed amounts are added automatically; variable bills
  remind you instead. A **subscriptions** tab shows what they cost per month and per year.
- **Savings goals** with on-track/behind status, and a **net worth** tracker with a chart.
- **CSV import** with a column-mapping screen (HDFC-style statements work out of the box), plus
  **CSV and JSON export**.
- **Daily backups** and a download-backup button.
- **Insights:** budget, trend, bill and goal observations, worked out locally.

Built with Next.js 16, TypeScript, Tailwind, shadcn/ui, SQLite + Drizzle and Recharts.

---

## Requirements

- Node.js 24 LTS (`nvm use` reads `.nvmrc`)
- For deployment: Docker with Compose, and a Cloudflare account (for the tunnel)

## Run locally

```bash
npm install
cp .env.example .env
npm run create-user   # one-time: choose a username and password (12+ characters)
npm run dev           # http://localhost:3000, then sign in
```

There is no sign-up page. `create-user` is the only way to create the account. It asks for the
password in the terminal and never takes it from a command-line argument.

Use `http://localhost:3000` exactly: it must match `APP_ORIGIN` in `.env`. Form submissions from any
other origin are rejected as cross-site.

### Try it with sample data first

```bash
npm run seed:demo              # fills data/demo.db with a year of sample data and prints a login
npm run dev:demo               # the app on the demo data, with an amber "Demo mode" banner
npm run seed:demo -- --reset   # start the demo over
```

The demo uses its own database file and its own backup folder, and never touches your real data.
The app refuses to start in demo mode if both settings point at the same file. Set `DEMO_PASSWORD`
to choose the demo password; otherwise a random one is printed once.

## Commands

| Command                            | What it does                                                      |
| ---------------------------------- | ----------------------------------------------------------------- |
| `npm run dev`                      | Development server on http://localhost:3000                       |
| `npm run create-user`              | Create your user, or reset its password (signs out every session) |
| `npm run create-user -- --unlock`  | Clear a login lockout                                             |
| `npm run create-user -- --replace` | Delete the existing user and create a different one               |
| `npm run create-user -- --demo`    | The same, against the demo database                               |
| `npm run seed:demo`                | Fill the demo database (`--reset` to start over)                  |
| `npm run dev:demo`                 | Run the app on the demo database                                  |
| `npm run db:migrate`               | Apply database migrations (the app also does this when it starts) |
| `npm run check`                    | Typecheck, lint and run every unit test                           |
| `npm run test:e2e`                 | Production build, then browser tests in your Chrome (own test DB) |
| `npm run build` / `npm start`      | Production build and server                                       |

## Configuration (`.env`)

| Variable                  | Default                 | Meaning                                                                            |
| ------------------------- | ----------------------- | ---------------------------------------------------------------------------------- |
| `APP_ORIGIN`              | `http://localhost:3000` | The exact URL you use. Mutations from any other origin are refused (CSRF).         |
| `DATABASE_PATH`           | `./data/finance.db`     | Your database                                                                      |
| `DEMO_DATABASE_PATH`      | `./data/demo.db`        | The demo database (must be a different file)                                       |
| `BACKUP_DIR`              | `./backups`             | Where daily and manual backups go (`demo/` inside it for the demo)                 |
| `BASE_CURRENCY`           | `INR`                   | Default currency for budgets and totals; both are always available                 |
| `FX_AUTO_FETCH`           | `true`                  | Fetch daily USD→INR reference rates from Frankfurter (ECB). `false` = manual only  |
| `TRUST_CLOUDFLARE`        | `false`                 | Read the client IP from `CF-Connecting-IP`. Only `true` behind Cloudflare Tunnel   |
| `TZ`                      | server's zone           | Your time zone, e.g. `Asia/Kolkata`. Decides "today": month locks, recurring dates |
| `CLOUDFLARE_TUNNEL_TOKEN` |                         | Tunnel token, used by `docker-compose.yml`                                         |

`.env` holds secrets and is never committed; `.env.example` is the template.

## How a few things work

- **Two currencies.** Every transaction keeps its original amount and currency, plus the USD→INR rate
  for its date, so every amount can be shown in both. With `FX_AUTO_FETCH=true`, the first time a date
  needs a rate, the server asks Frankfurter for that date's ECB reference rate. Only the date is sent.
  You can type a rate on any transaction, or set rates under **Settings → Exchange rates**. Manual
  rates always win.
- **Money** is stored as whole paise and cents, never as floating-point numbers.
- **Locked months.** Past months are read-only so history can't change by accident. Unlock one from the
  transactions or history page, edit, then lock it again. CSV imports and automatic recurring entries
  may still add to locked months.
- **Recurring items** are added by a background job at startup and hourly. A rule never back-fills
  months before it was created, and the same date is never added twice. Editing a reminder that's
  overdue keeps the unpaid bill.
- **"Today"** is the server's date in `TZ`. Docker defaults to `Asia/Kolkata` (see
  `docker-compose.yml`); without it a container runs on UTC, 5½ hours behind India.

## Backups and restore

Backups run automatically: once a day the server writes a snapshot of the database to `BACKUP_DIR`.
It uses SQLite's online backup API, so this is safe while the app runs. Each snapshot is
integrity-checked before it's kept, and files are readable only by the app's user (`0600`).

- **Kept:** the last 30 daily backups, the first backup of each month for 12 months, and the 20 most
  recent manual ones.
- **Before upgrades:** when an update changes the database structure, an `-upgrade` backup is taken
  first (the 5 newest are kept). If it can't be written, the app refuses to start rather than
  upgrade without a way back.
- **Manual:** **Settings → Backups** has **Back up now** and a download link for every backup.
- **Off the machine:** `BACKUP_DIR` is on the same disk as the database, so also copy backups
  somewhere else. For example, a nightly `rsync` to another machine or an encrypted cloud drive, or
  just download one from the Backups page now and then. **More → Import & export → Everything
  (JSON)** is a second, readable copy of your data.

### Restore a backup

A backup is a complete SQLite database file. To restore one, stop the app and put it in place of the
database:

```bash
# Local
cp backups/finance-2026-10-27-031500-daily.db data/finance.db
rm -f data/finance.db-wal data/finance.db-shm   # important: drop the old write-ahead log
npm run dev

# Docker
docker compose stop app
cp backups/finance-2026-10-27-031500-daily.db data/finance.db
rm -f data/finance.db-wal data/finance.db-shm
sudo chown 1001:1001 data/finance.db
docker compose start app
```

Deleting the `-wal` and `-shm` files matters. If they're left behind, SQLite may try to replay the
old database's pending changes on top of the restored file. To check a backup before restoring it:
`sqlite3 <file> "pragma integrity_check"` should print `ok`.

## Deploy securely (home server, Docker and Cloudflare Tunnel)

The container publishes **no ports**. It's reachable only through a Cloudflare Tunnel, so nothing on
your home network needs to be opened.

1. **Get the code onto the server** and create the env file:

   ```bash
   git clone <your copy> finance && cd finance
   cp .env.example .env
   ```

   In `.env` set:
   - `APP_ORIGIN=https://finance.your-domain.com` (your real hostname, `https`)
   - `TRUST_CLOUDFLARE=true`
   - `CLOUDFLARE_TUNNEL_TOKEN`: create the tunnel in Cloudflare Zero Trust → Networks → Tunnels.

2. **Data folders**, owned by the container's user (uid 1001) and private to it:

   ```bash
   mkdir -p data backups
   sudo chown 1001:1001 data backups
   chmod 700 data backups
   ```

3. **Build, then create your account inside the container:**

   ```bash
   docker compose build
   docker compose run --rm app node scripts/create-user.cjs   # add --unlock to clear a lockout
   ```

4. **Start it:**

   ```bash
   docker compose up -d
   ```

5. **Point the tunnel at the app.** In the tunnel's _Public Hostname_ settings, map
   `finance.your-domain.com` to `http://app:3000`. Leave **HTTP Host Header** empty, so cloudflared
   forwards the original host; otherwise Next.js rejects form submissions as cross-site.

6. **Strongly recommended: put Cloudflare Access in front.** There's no two-factor login in the app.
   A Zero Trust → Access → Application for `finance.your-domain.com`, with a policy that allows only
   your email (one-time PIN or your identity provider), adds a second factor before anyone can even
   reach the login page. You can also add a Cloudflare rate-limiting rule on `/login`.

### What the deployment already does

- **The container:** runs as a non-root user on a read-only filesystem, with all Linux capabilities
  dropped and `no-new-privileges` set. The only writable mounts are `/data`, `/backups` and a tmpfs.
- **Every response:** carries a strict Content-Security-Policy with a per-request nonce, `HSTS` (once
  you're on `https`), `X-Frame-Options: DENY`, `nosniff`, `no-referrer`, `noindex` (plus
  `/robots.txt` disallowing everything) and `Cache-Control: no-store`.
- **The session cookie:** is `HttpOnly`, `SameSite=Strict`, and `Secure` with the `__Host-` prefix on
  https. It lasts 30 days at most and expires after 7 days of inactivity. **Settings → Sessions** lists
  your devices and has **Log out everywhere**.
- **Logins:** 5 wrong passwords lock the account for 15 minutes, doubling each time up to 4 hours.
  Each network is separately limited to 20 failures per 15 minutes (behind Cloudflare; otherwise
  that's one shared limit, since other address headers can be faked). A browser you've signed in on
  before is a **trusted device**: strangers can't lock it out, though it gets only 5 wrong
  passwords of its own before it's forgotten. **Log out everywhere** forgets trusted devices too.
  Passwords are hashed with argon2id.
- **Health check:** the image checks itself every 30 seconds, and the tunnel only starts once the
  app is healthy. `docker compose ps` shows the status. Docker doesn't restart an unhealthy
  container by itself, only one that exits.

### Updating

```bash
git pull
docker compose up -d --build
```

Database migrations apply automatically when the app starts, right after an automatic `-upgrade`
backup. Clicking **Back up now** before updating doesn't hurt either.

## Security

See [SECURITY.md](SECURITY.md) for the security model and the auth-bypass review: what was checked,
how, and how to re-run the checks.

## Tests

```bash
npm run check      # typecheck + lint + every unit test
npm run test:e2e   # production build + browser tests (uses your installed Google Chrome)
```

The browser tests start their own server on port 3100 with a throwaway database in `data/e2e/`. They
cover signing in, the lockout and trusted devices, adding a transaction from the keyboard, CSV
import, CSRF and security headers, and that a failed action shows its error.

GitHub Actions (`.github/workflows/ci.yml`) runs all of this on every push, and also builds the
Docker image. It then starts the container read-only, waits for it to be healthy, and checks the
time zone and the bundled `create-user` script inside it.

The tests include budget maths, recurring schedules, auth (sessions, lockouts, the proxy), import and
export, backups, insights, and two safety nets:

- every server action, page and API route checks the session itself;
- the scripts refuse to let demo mode touch real data.
