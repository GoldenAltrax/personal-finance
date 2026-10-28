/**
 * Recurring transactions and bills.
 *
 * - Auto-add rules (fixed amounts: rent, Netflix) post a transaction on each due
 *   date. The server runs postDueRecurring() at startup and hourly; the unique
 *   (rule, date) index makes reruns harmless.
 * - Reminder rules (variable bills: electricity) only show as due; you mark each
 *   occurrence paid with the real amount, or skip it.
 *
 * Rules never backfill: a new or resumed rule starts at its first occurrence on
 * or after today. Auto-posting is the schedule you set up, so it also posts into
 * a month that locked while the server was down; marking a reminder paid is a
 * normal edit and respects the month lock.
 */
import { and, asc, desc, eq, isNotNull, lte, max } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { CURRENCIES, TXN_KINDS, categories, paymentMethods, recurringRules, transactions } from "@/db/schema";
import { addDays, isIsoDate, ymOf } from "@/lib/dates";
import { UserError, parseInput } from "@/lib/errors";
import { parseAmount } from "@/lib/money";
import { assertMonthEditable } from "@/lib/months";
import { FREQUENCIES, nextOccurrence, occurrencesBetween, type Schedule } from "./schedule";

export const RULE_NAME_MAX = 60;
export type RecurringRule = typeof recurringRules.$inferSelect;

const checkbox = z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean());
const emptyToNull = (v: unknown) => (v === "" || v === undefined || v === null ? null : v);

export const recurringInputSchema = z
  .object({
    name: z
      .string("Give it a name.")
      .trim()
      .min(1, "Give it a name.")
      .max(RULE_NAME_MAX, `Names must be at most ${RULE_NAME_MAX} characters.`),
    kind: z.enum(TXN_KINDS, "Choose income or expense."),
    amount: z.string("Enter an amount.").transform((s, ctx) => {
      const minor = parseAmount(s);
      if (!minor) {
        ctx.addIssue({ code: "custom", message: "Enter an amount greater than zero, like 649 or 1,199.00." });
        return z.NEVER;
      }
      return minor;
    }),
    currency: z.enum(CURRENCIES, "Choose a currency."),
    categoryId: z.coerce.number("Choose a category.").int().positive("Choose a category."),
    paymentMethodId: z.preprocess(emptyToNull, z.coerce.number().int().positive().nullable()),
    note: z
      .string()
      .optional()
      .transform((s) => s?.trim() || null)
      .pipe(z.string().max(200, "Notes must be at most 200 characters.").nullable()),
    frequency: z.enum(FREQUENCIES, "Choose how often it repeats."),
    interval: z.coerce
      .number("Enter how often it repeats.")
      .int("Enter a whole number.")
      .min(1, "Repeat at least every 1.")
      .max(52, "That's too far apart."),
    startDate: z.string("Enter a start date.").refine(isIsoDate, "Enter a valid start date."),
    endDate: z.preprocess(emptyToNull, z.string().refine(isIsoDate, "Enter a valid end date.").nullable()),
    autoPost: checkbox,
    isSubscription: checkbox,
  })
  .refine((r) => !r.endDate || r.endDate >= r.startDate, {
    message: "The end date must be on or after the start date.",
  });

export type RecurringInput = z.output<typeof recurringInputSchema>;
export const RECURRING_FIELDS = [
  "name",
  "kind",
  "amount",
  "currency",
  "categoryId",
  "paymentMethodId",
  "note",
  "frequency",
  "interval",
  "startDate",
  "endDate",
  "autoPost",
  "isSubscription",
] as const;

export const scheduleOf = (
  r: Pick<RecurringRule, "frequency" | "interval" | "startDate" | "endDate" | "dayOfMonth">,
): Schedule => ({
  frequency: r.frequency,
  interval: r.interval,
  startDate: r.startDate,
  endDate: r.endDate,
  dayOfMonth: r.dayOfMonth,
});

function getRule(db: Db, id: number): RecurringRule {
  const rule = db.select().from(recurringRules).where(eq(recurringRules.id, id)).get();
  if (!rule) throw new UserError("That recurring item no longer exists.");
  return rule;
}

function checkReferences(db: Db, data: RecurringInput, existing?: RecurringRule) {
  const category = db.select().from(categories).where(eq(categories.id, data.categoryId)).get();
  if (!category) throw new UserError("Choose a category.");
  if (category.kind !== data.kind) {
    throw new UserError(`"${category.name}" is an ${category.kind} category. Pick one for ${data.kind}.`);
  }
  if (category.archived && existing?.categoryId !== category.id) {
    throw new UserError(`"${category.name}" is archived. Restore it in Settings to use it again.`);
  }
  if (data.paymentMethodId !== null) {
    const method = db.select().from(paymentMethods).where(eq(paymentMethods.id, data.paymentMethodId)).get();
    if (!method) throw new UserError("That payment method no longer exists.");
    if (method.archived && existing?.paymentMethodId !== method.id) {
      throw new UserError(`"${method.name}" is archived. Restore it in Settings to use it again.`);
    }
  }
}

function lastPostedDate(db: Db, ruleId: number): string | null {
  return (
    db
      .select({ last: max(transactions.date) })
      .from(transactions)
      .where(eq(transactions.recurringRuleId, ruleId))
      .get()?.last ?? null
  );
}

/** Where the schedule picks up: never before today, the start, or the last posted occurrence. */
function resumeFrom(schedule: Schedule, today: string, lastPosted: string | null): string {
  return [schedule.startDate, today, lastPosted ? addDays(lastPosted, 1) : ""].reduce((a, b) =>
    a > b ? a : b,
  );
}

function values(data: RecurringInput) {
  return {
    name: data.name,
    kind: data.kind,
    amountMinor: data.amount,
    currency: data.currency,
    categoryId: data.categoryId,
    paymentMethodId: data.paymentMethodId,
    note: data.note,
    frequency: data.frequency,
    interval: data.interval,
    dayOfMonth: data.frequency === "weekly" ? null : Number(data.startDate.slice(8, 10)),
    startDate: data.startDate,
    endDate: data.endDate,
    autoPost: data.autoPost,
    isSubscription: data.isSubscription,
  };
}

export function createRule(db: Db, input: unknown, { today }: { today: string }): RecurringRule {
  const data = parseInput(recurringInputSchema, input);
  checkReferences(db, data);
  const v = values(data);
  const next = nextOccurrence(scheduleOf(v), resumeFrom(scheduleOf(v), today, null));
  if (!next) throw new UserError("That schedule has already ended. Check the end date.");
  return db
    .insert(recurringRules)
    .values({ ...v, nextRunDate: next, active: true })
    .returning()
    .get();
}

export function updateRule(db: Db, id: number, input: unknown, { today }: { today: string }): RecurringRule {
  const data = parseInput(recurringInputSchema, input);
  const existing = getRule(db, id);
  checkReferences(db, data, existing);
  const v = values(data);
  // An active reminder that's overdue keeps its unpaid occurrence: editing the amount
  // or note mustn't make a bill you haven't paid disappear. Everything else resumes from today.
  const keepsBacklog = !existing.autoPost && !v.autoPost && existing.active && existing.nextRunDate < today;
  const from = keepsBacklog ? existing.nextRunDate : today;
  const next = nextOccurrence(scheduleOf(v), resumeFrom(scheduleOf(v), from, lastPostedDate(db, id)));
  return db
    .update(recurringRules)
    .set({ ...v, nextRunDate: next ?? existing.nextRunDate, active: next ? existing.active : false })
    .where(eq(recurringRules.id, id))
    .returning()
    .get();
}

/** Pause or resume. Resuming skips whatever fell due while paused. */
export function setRuleActive(db: Db, id: number, active: boolean, { today }: { today: string }): void {
  const rule = getRule(db, id);
  if (!active) {
    db.update(recurringRules).set({ active: false }).where(eq(recurringRules.id, id)).run();
    return;
  }
  const next = nextOccurrence(scheduleOf(rule), resumeFrom(scheduleOf(rule), today, lastPostedDate(db, id)));
  if (!next) throw new UserError("This schedule has ended. Edit its end date to resume it.");
  db.update(recurringRules).set({ active: true, nextRunDate: next }).where(eq(recurringRules.id, id)).run();
}

/** Delete the rule. Transactions it already added stay (they just lose the link). */
export function deleteRule(db: Db, id: number): void {
  getRule(db, id);
  db.delete(recurringRules).where(eq(recurringRules.id, id)).run();
}

function insertOccurrence(
  db: Db,
  rule: RecurringRule,
  date: string,
  amountMinor: number,
  fxRateMicro: number,
) {
  return db
    .insert(transactions)
    .values({
      date,
      kind: rule.kind,
      amountMinor,
      currency: rule.currency,
      fxRateMicro,
      categoryId: rule.categoryId,
      paymentMethodId: rule.paymentMethodId,
      note: rule.note ?? rule.name,
      recurringRuleId: rule.id,
      fromRecurring: true,
    })
    .onConflictDoNothing()
    .run().changes;
}

/** Move a rule past `date`, or end it when nothing is left. */
function advance(db: Db, rule: RecurringRule, date: string) {
  const next = nextOccurrence(scheduleOf(rule), addDays(date, 1));
  db.update(recurringRules)
    .set(next ? { nextRunDate: next } : { active: false })
    .where(eq(recurringRules.id, rule.id))
    .run();
}

export interface PostDeps {
  today: string;
  rateFor: (date: string) => Promise<number>;
}

/** Add every auto-add occurrence due up to today. Safe to run any number of times. */
export async function postDueRecurring(db: Db, { today, rateFor }: PostDeps): Promise<number> {
  const due = db
    .select()
    .from(recurringRules)
    .where(
      and(
        eq(recurringRules.active, true),
        eq(recurringRules.autoPost, true),
        lte(recurringRules.nextRunDate, today),
      ),
    )
    .all();
  let posted = 0;
  for (const rule of due) {
    for (const date of occurrencesBetween(scheduleOf(rule), rule.nextRunDate, today)) {
      const rate = await rateFor(date);
      posted += insertOccurrence(db, rule, date, rule.amountMinor, rate);
    }
    advance(db, rule, today);
  }
  return posted;
}

function getDueReminder(db: Db, id: number, date: string): RecurringRule {
  const rule = getRule(db, id);
  if (rule.autoPost || !rule.active || rule.nextRunDate !== date) {
    throw new UserError("That bill isn't due any more. Refresh the page.");
  }
  return rule;
}

/** Record a reminder's next occurrence as paid, with the amount actually paid. */
export async function markOccurrencePaid(
  db: Db,
  id: number,
  input: { date: string; amount: unknown },
  deps: PostDeps & { now?: Date },
): Promise<void> {
  const rule = getDueReminder(db, id, input.date);
  const amount = typeof input.amount === "string" ? parseAmount(input.amount) : null;
  if (!amount) throw new UserError("Enter the amount you paid, like 2,340.50.");
  assertMonthEditable(db, ymOf(input.date), deps.now);
  const rate = await deps.rateFor(input.date);
  db.transaction((tx) => {
    insertOccurrence(tx, rule, input.date, amount, rate);
    advance(tx, rule, input.date);
  });
}

/** Skip a reminder's next occurrence without recording anything. */
export function skipOccurrence(db: Db, id: number, date: string): void {
  advance(db, getDueReminder(db, id, date), date);
}

// ---------------------------------------------------------------- reading

export interface RuleView extends RecurringRule {
  category: { name: string; color: string; icon: string };
  paymentMethod: string | null;
  lastPosted: string | null;
}

export function listRules(db: Db): RuleView[] {
  // Last posted date per rule in one grouped query (not one query per rule).
  const lastPosted = new Map(
    db
      .select({ ruleId: transactions.recurringRuleId, last: max(transactions.date) })
      .from(transactions)
      .where(isNotNull(transactions.recurringRuleId))
      .groupBy(transactions.recurringRuleId)
      .all()
      .map((r) => [r.ruleId, r.last]),
  );
  const rows = db
    .select({ rule: recurringRules, category: categories, method: paymentMethods.name })
    .from(recurringRules)
    .innerJoin(categories, eq(categories.id, recurringRules.categoryId))
    .leftJoin(paymentMethods, eq(paymentMethods.id, recurringRules.paymentMethodId))
    .orderBy(desc(recurringRules.active), asc(recurringRules.nextRunDate), asc(recurringRules.name))
    .all();
  return rows.map(({ rule, category, method }) => ({
    ...rule,
    category: { name: category.name, color: category.color, icon: category.icon },
    paymentMethod: method,
    lastPosted: lastPosted.get(rule.id) ?? null,
  }));
}

/** How far ahead a reminder can be marked paid. */
export const PAYABLE_DAYS_AHEAD = 7;

export interface Upcoming {
  rule: Pick<
    RuleView,
    "id" | "name" | "kind" | "amountMinor" | "currency" | "autoPost" | "isSubscription" | "category"
  >;
  date: string;
  /** A reminder whose due date has passed without being marked paid or skipped. */
  overdue: boolean;
  /** A reminder's next occurrence, once it's within a week, can be marked paid or skipped. */
  actionable: boolean;
}

/** What's due in the next `days` days, plus overdue reminders, earliest first. */
export function upcoming(
  rules: readonly RuleView[],
  { today, days }: { today: string; days: number },
): Upcoming[] {
  const until = addDays(today, days);
  const payableUntil = addDays(today, PAYABLE_DAYS_AHEAD);
  const out: Upcoming[] = [];
  for (const r of rules) {
    if (!r.active) continue;
    const s = scheduleOf(r);
    // Auto-add rules that are due today are posted by the background job; don't call them overdue.
    for (const date of occurrencesBetween(s, r.nextRunDate, until, 24)) {
      out.push({
        rule: r,
        date,
        overdue: !r.autoPost && date < today,
        actionable: !r.autoPost && date === r.nextRunDate && date <= payableUntil,
      });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.rule.name.localeCompare(b.rule.name));
}
