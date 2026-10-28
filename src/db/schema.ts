/**
 * Database schema.
 *
 * Conventions (kept Postgres-friendly so a later move is a dialect swap):
 * - Money is always an integer in minor units (paise / cents) in `*_minor` columns.
 * - Every money column has a sibling `currency` column ("INR" | "USD").
 * - FX rates are integers: INR per 1 USD × 1_000_000 (`*_micro`).
 * - Calendar dates are ISO text "YYYY-MM-DD"; months are "YYYY-MM".
 * - Timestamps are integer milliseconds since epoch.
 */
import { sql } from "drizzle-orm";
import { check, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { CURRENCIES, TXN_KINDS } from "./enums";

export { CURRENCIES, TXN_KINDS };
export type { Currency, TxnKind } from "./enums";

const id = () => integer("id").primaryKey({ autoIncrement: true });
const createdAt = () =>
  integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(cast(unixepoch('subsec') * 1000 as integer))`);
const updatedAt = () =>
  integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(cast(unixepoch('subsec') * 1000 as integer))`)
    .$onUpdate(() => new Date());
const currency = (name = "currency") => text(name, { enum: CURRENCIES }).notNull();
const currencyCheck = (table: string, col = "currency") =>
  check(`${table}_${col}_check`, sql.raw(`"${col}" in ('INR', 'USD')`));

// ---------------------------------------------------------------- auth

export const users = sqliteTable("users", {
  id: id(),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  failedLoginCount: integer("failed_login_count").notNull().default(0),
  lockedUntil: integer("locked_until", { mode: "timestamp_ms" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const sessions = sqliteTable(
  "sessions",
  {
    // SHA-256 (hex) of the random session token. The raw token only ever lives in the cookie.
    id: text("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
    lastSeenAt: integer("last_seen_at", { mode: "timestamp_ms" }).notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    userAgent: text("user_agent"),
    ip: text("ip"),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const loginAttempts = sqliteTable(
  "login_attempts",
  {
    id: id(),
    ip: text("ip").notNull(),
    username: text("username").notNull(),
    success: integer("success", { mode: "boolean" }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("login_attempts_ip_idx").on(t.ip, t.createdAt),
    index("login_attempts_username_idx").on(t.username, t.createdAt),
  ],
);

/**
 * Browsers that have signed in successfully before. A trusted device skips the
 * account lockout (with its own small failure budget), so strangers hammering
 * the login page can't lock the owner out.
 */
export const trustedDevices = sqliteTable(
  "trusted_devices",
  {
    // SHA-256 (hex) of the random device token; the raw token only lives in the cookie.
    id: text("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    failedCount: integer("failed_count").notNull().default(0),
    createdAt: createdAt(),
    lastUsedAt: integer("last_used_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [index("trusted_devices_user_idx").on(t.userId)],
);

// ---------------------------------------------------------------- reference data

export const categories = sqliteTable(
  "categories",
  {
    id: id(),
    name: text("name").notNull(),
    kind: text("kind", { enum: TXN_KINDS }).notNull(),
    color: text("color").notNull().default("#64748b"),
    icon: text("icon").notNull().default("circle"),
    sortOrder: integer("sort_order").notNull().default(0),
    archived: integer("archived", { mode: "boolean" }).notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("categories_name_kind_uq").on(t.name, t.kind),
    check("categories_kind_check", sql`${t.kind} in ('income', 'expense')`),
  ],
);

export const paymentMethods = sqliteTable("payment_methods", {
  id: id(),
  name: text("name").notNull().unique(),
  archived: integer("archived", { mode: "boolean" }).notNull().default(false),
  createdAt: createdAt(),
});

export const tags = sqliteTable("tags", {
  id: id(),
  name: text("name").notNull().unique(),
  createdAt: createdAt(),
});

export const appSettings = sqliteTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

// ---------------------------------------------------------------- FX

export const fxRates = sqliteTable("fx_rates", {
  date: text("date").primaryKey(),
  usdInrMicro: integer("usd_inr_micro").notNull(),
  source: text("source", { enum: ["ecb", "manual"] }).notNull(),
  fetchedAt: integer("fetched_at", { mode: "timestamp_ms" }).notNull(),
});

// ---------------------------------------------------------------- budgets

export const months = sqliteTable("months", {
  // "YYYY-MM". Past months are read-only unless `unlocked` is true.
  ym: text("ym").primaryKey(),
  unlocked: integer("unlocked", { mode: "boolean" }).notNull().default(false),
  note: text("note"),
});

export const budgets = sqliteTable(
  "budgets",
  {
    id: id(),
    ym: text("ym").notNull(),
    categoryId: integer("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
    amountMinor: integer("amount_minor").notNull(),
    currency: currency(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("budgets_ym_category_uq").on(t.ym, t.categoryId),
    check("budgets_amount_check", sql`${t.amountMinor} >= 0`),
    currencyCheck("budgets"),
  ],
);

// ---------------------------------------------------------------- recurring

export const recurringRules = sqliteTable(
  "recurring_rules",
  {
    id: id(),
    name: text("name").notNull(),
    kind: text("kind", { enum: TXN_KINDS }).notNull(),
    amountMinor: integer("amount_minor").notNull(),
    currency: currency(),
    categoryId: integer("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "restrict" }),
    paymentMethodId: integer("payment_method_id").references(() => paymentMethods.id, {
      onDelete: "set null",
    }),
    note: text("note"),
    frequency: text("frequency", { enum: ["weekly", "monthly", "yearly"] }).notNull(),
    interval: integer("interval").notNull().default(1),
    // For monthly/yearly rules: preferred day, clamped to month length (e.g. 31 → 28/29/30).
    dayOfMonth: integer("day_of_month"),
    startDate: text("start_date").notNull(),
    endDate: text("end_date"),
    nextRunDate: text("next_run_date").notNull(),
    isSubscription: integer("is_subscription", { mode: "boolean" }).notNull().default(false),
    // true: the transaction is added automatically on each due date (fixed amounts).
    // false: a reminder only; you mark each occurrence paid (with the real amount) or skip it.
    autoPost: integer("auto_post", { mode: "boolean" }).notNull().default(true),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("recurring_next_run_idx").on(t.active, t.nextRunDate),
    check("recurring_amount_check", sql`${t.amountMinor} > 0`),
    check("recurring_interval_check", sql`${t.interval} >= 1`),
    currencyCheck("recurring_rules"),
  ],
);

// ---------------------------------------------------------------- imports

export const importMappings = sqliteTable("import_mappings", {
  id: id(),
  name: text("name").notNull().unique(),
  // JSON: column → field mapping, date format, sign convention, etc.
  config: text("config", { mode: "json" }).notNull(),
  createdAt: createdAt(),
});

export const imports = sqliteTable("imports", {
  id: id(),
  filename: text("filename").notNull(),
  mappingId: integer("mapping_id").references(() => importMappings.id, { onDelete: "set null" }),
  rowCount: integer("row_count").notNull(),
  importedCount: integer("imported_count").notNull(),
  createdAt: createdAt(),
});

// ---------------------------------------------------------------- transactions

export const transactions = sqliteTable(
  "transactions",
  {
    id: id(),
    date: text("date").notNull(),
    kind: text("kind", { enum: TXN_KINDS }).notNull(),
    // Always positive; `kind` gives the direction.
    amountMinor: integer("amount_minor").notNull(),
    currency: currency(),
    // INR per USD × 1e6 on `date`; lets every transaction be shown in both currencies.
    fxRateMicro: integer("fx_rate_micro").notNull(),
    categoryId: integer("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "restrict" }),
    paymentMethodId: integer("payment_method_id").references(() => paymentMethods.id, {
      onDelete: "set null",
    }),
    note: text("note"),
    recurringRuleId: integer("recurring_rule_id").references(() => recurringRules.id, {
      onDelete: "set null",
    }),
    // Added by a recurring rule. Kept when the rule is deleted (recurringRuleId becomes null).
    fromRecurring: integer("from_recurring", { mode: "boolean" }).notNull().default(false),
    importId: integer("import_id").references(() => imports.id, { onDelete: "set null" }),
    // Fingerprint of the source CSV row, for duplicate detection on re-import.
    importHash: text("import_hash"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("transactions_date_idx").on(t.date),
    index("transactions_category_date_idx").on(t.categoryId, t.date),
    uniqueIndex("transactions_import_hash_uq").on(t.importHash),
    // One auto-created transaction per rule per date, so a re-run can't double-post.
    uniqueIndex("transactions_recurring_date_uq").on(t.recurringRuleId, t.date),
    check("transactions_amount_check", sql`${t.amountMinor} > 0`),
    check("transactions_fx_check", sql`${t.fxRateMicro} > 0`),
    check("transactions_kind_check", sql`${t.kind} in ('income', 'expense')`),
    currencyCheck("transactions"),
  ],
);

export const transactionTags = sqliteTable(
  "transaction_tags",
  {
    transactionId: integer("transaction_id")
      .notNull()
      .references(() => transactions.id, { onDelete: "cascade" }),
    tagId: integer("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.transactionId, t.tagId] }), index("transaction_tags_tag_idx").on(t.tagId)],
);

// ---------------------------------------------------------------- goals & net worth

export const goals = sqliteTable(
  "goals",
  {
    id: id(),
    name: text("name").notNull(),
    targetMinor: integer("target_minor").notNull(),
    // Saved so far is the sum of goal_contributions, in this currency.
    currency: currency(),
    deadline: text("deadline"),
    color: text("color").notNull().default("#22c55e"),
    icon: text("icon").notNull().default("target"),
    archived: integer("archived", { mode: "boolean" }).notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [check("goals_target_check", sql`${t.targetMinor} > 0`), currencyCheck("goals")],
);

export const goalContributions = sqliteTable(
  "goal_contributions",
  {
    id: id(),
    goalId: integer("goal_id")
      .notNull()
      .references(() => goals.id, { onDelete: "cascade" }),
    date: text("date").notNull(),
    // Positive adds money to the goal, negative withdraws it (goal's currency).
    amountMinor: integer("amount_minor").notNull(),
    note: text("note"),
    createdAt: createdAt(),
  },
  (t) => [
    index("goal_contributions_goal_idx").on(t.goalId, t.date),
    check("goal_contributions_amount_check", sql`${t.amountMinor} <> 0`),
  ],
);

export const netWorthAccounts = sqliteTable(
  "nw_accounts",
  {
    id: id(),
    name: text("name").notNull(),
    type: text("type", { enum: ["asset", "liability"] }).notNull(),
    currency: currency(),
    sortOrder: integer("sort_order").notNull().default(0),
    archived: integer("archived", { mode: "boolean" }).notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    check("nw_accounts_type_check", sql`${t.type} in ('asset', 'liability')`),
    currencyCheck("nw_accounts"),
  ],
);

export const netWorthSnapshots = sqliteTable(
  "nw_snapshots",
  {
    id: id(),
    accountId: integer("account_id")
      .notNull()
      .references(() => netWorthAccounts.id, { onDelete: "cascade" }),
    ym: text("ym").notNull(),
    // Liabilities are stored as positive balances; type decides the sign.
    balanceMinor: integer("balance_minor").notNull(),
    // Rate used to show this balance in the other currency.
    fxRateMicro: integer("fx_rate_micro").notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("nw_snapshots_account_ym_uq").on(t.accountId, t.ym)],
);
