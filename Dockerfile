# syntax=docker/dockerfile:1

FROM node:24-bookworm-slim AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# --- deps
# better-sqlite3 ships a prebuilt Linux binary inside the package, but some npm versions still try
# to compile it with node-gyp (which needs Python and a compiler the slim image doesn't have).
# No runtime dependency needs an install script (only build tools like esbuild have one, and they
# work without it), so skip them all.
FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

# --- build
FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build && npm run build:scripts

# --- runtime: minimal, non-root
FROM base AS runner
ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    DATABASE_PATH=/data/finance.db \
    BACKUP_DIR=/backups
RUN groupadd --system --gid 1001 app && useradd --system --uid 1001 --gid app app \
  && mkdir -p /data /backups && chown app:app /data /backups && chmod 700 /data /backups
# The app's own files belong to root, so the app user can read but never change them.
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
# No public/ folder: the app has no static files of its own (git doesn't keep the empty folder).
# Add `COPY --from=build /app/public ./public` here if that changes.
# SQL migrations, applied automatically when the app opens the database.
COPY --from=build /app/drizzle ./drizzle
# create-user, bundled to plain JS (the image has no TypeScript runner):
#   docker compose run --rm app node scripts/create-user.cjs
COPY --from=build /app/dist/scripts ./scripts
USER app
EXPOSE 3000
# /robots.txt is public and served by the app itself, so it shows the server is answering.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/robots.txt').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "server.js"]
