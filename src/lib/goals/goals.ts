/**
 * Savings goals. A goal has a target in one currency; what's saved is the sum
 * of its contributions (deposits positive, withdrawals negative). Goal money is
 * tracked separately from transactions, so it never counts as spending.
 */
import { desc, eq, gte, sql, sum } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { CURRENCIES, goalContributions, goals } from "@/db/schema";
import { addDays, daysBetween, isIsoDate, todayIso } from "@/lib/dates";
import { UserError, parseInput } from "@/lib/errors";
import { formatMoney, parseAmount } from "@/lib/money";
import { HEX_COLOR_RE, ICON_NAMES } from "@/lib/reference/appearance";

export const GOAL_NAME_MAX = 60;
const DAYS_PER_MONTH = 30.4375;
/** Recent saving rate window for the projected finish date. */
const RATE_WINDOW_DAYS = 90;

export type Goal = typeof goals.$inferSelect;
export type Contribution = typeof goalContributions.$inferSelect;

const emptyToNull = (v: unknown) => (v === "" || v === undefined || v === null ? null : v);
const positiveAmount = (message: string) =>
  z.string(message).transform((s, ctx) => {
    const minor = parseAmount(s);
    if (!minor) {
      ctx.addIssue({ code: "custom", message });
      return z.NEVER;
    }
    return minor;
  });

export const goalSchema = z.object({
  name: z
    .string("Give the goal a name.")
    .trim()
    .min(1, "Give the goal a name.")
    .max(GOAL_NAME_MAX, `Names must be at most ${GOAL_NAME_MAX} characters.`),
  target: positiveAmount("Enter a target greater than zero, like 2,00,000."),
  currency: z.enum(CURRENCIES, "Choose a currency."),
  deadline: z.preprocess(emptyToNull, z.string().refine(isIsoDate, "Enter a valid date.").nullable()),
  color: z.string().trim().toLowerCase().regex(HEX_COLOR_RE, "Pick a colour."),
  icon: z.enum(ICON_NAMES, "Pick an icon."),
});

export const contributionSchema = z.object({
  amount: positiveAmount("Enter an amount greater than zero."),
  direction: z.enum(["add", "withdraw"]).default("add"),
  date: z.string("Enter a date.").refine(isIsoDate, "Enter a valid date."),
  note: z
    .string()
    .optional()
    .transform((s) => s?.trim() || null)
    .pipe(z.string().max(200, "Notes must be at most 200 characters.").nullable()),
});

export const GOAL_FIELDS = ["name", "target", "currency", "deadline", "color", "icon"] as const;
export const CONTRIBUTION_FIELDS = ["amount", "direction", "date", "note"] as const;

function getGoal(db: Db, id: number): Goal {
  const goal = db.select().from(goals).where(eq(goals.id, id)).get();
  if (!goal) throw new UserError("That goal no longer exists.");
  return goal;
}

export function savedFor(db: Db, goalId: number): number {
  return Number(
    db
      .select({ total: sum(goalContributions.amountMinor) })
      .from(goalContributions)
      .where(eq(goalContributions.goalId, goalId))
      .get()?.total ?? 0,
  );
}

export function createGoal(db: Db, input: unknown): Goal {
  const g = parseInput(goalSchema, input);
  return db
    .insert(goals)
    .values({
      name: g.name,
      targetMinor: g.target,
      currency: g.currency,
      deadline: g.deadline,
      color: g.color,
      icon: g.icon,
    })
    .returning()
    .get();
}

export function updateGoal(db: Db, id: number, input: unknown): Goal {
  const g = parseInput(goalSchema, input);
  const existing = getGoal(db, id);
  if (g.currency !== existing.currency && hasContributions(db, id)) {
    throw new UserError(
      `This goal's money is recorded in ${existing.currency}, so its currency can't change.`,
    );
  }
  return db
    .update(goals)
    .set({
      name: g.name,
      targetMinor: g.target,
      currency: g.currency,
      deadline: g.deadline,
      color: g.color,
      icon: g.icon,
    })
    .where(eq(goals.id, id))
    .returning()
    .get();
}

function hasContributions(db: Db, goalId: number) {
  return !!db
    .select({ id: goalContributions.id })
    .from(goalContributions)
    .where(eq(goalContributions.goalId, goalId))
    .get();
}

export function setGoalArchived(db: Db, id: number, archived: boolean): void {
  getGoal(db, id);
  db.update(goals).set({ archived }).where(eq(goals.id, id)).run();
}

/** Delete a goal and its history. */
export function deleteGoal(db: Db, id: number): void {
  getGoal(db, id);
  db.delete(goals).where(eq(goals.id, id)).run();
}

export function addContribution(db: Db, goalId: number, input: unknown): Contribution {
  const c = parseInput(contributionSchema, input);
  return db.transaction((tx) => {
    const goal = getGoal(tx, goalId);
    if (goal.archived) throw new UserError("This goal is archived. Restore it to add or withdraw money.");
    const saved = savedFor(tx, goalId);
    if (c.direction === "withdraw" && c.amount > saved) {
      throw new UserError(`Only ${formatMoney(saved, goal.currency)} is saved in this goal.`);
    }
    return tx
      .insert(goalContributions)
      .values({
        goalId,
        date: c.date,
        amountMinor: c.direction === "add" ? c.amount : -c.amount,
        note: c.note,
      })
      .returning()
      .get();
  });
}

/** Remove one entry from a goal's history, as long as the balance doesn't go below zero. */
export function deleteContribution(db: Db, id: number): void {
  db.transaction((tx) => {
    const entry = tx.select().from(goalContributions).where(eq(goalContributions.id, id)).get();
    if (!entry) throw new UserError("That entry no longer exists.");
    if (savedFor(tx, entry.goalId) - entry.amountMinor < 0) {
      throw new UserError("Removing this would leave the goal below zero. Remove a later withdrawal first.");
    }
    tx.delete(goalContributions).where(eq(goalContributions.id, id)).run();
  });
}

export function listContributions(db: Db, goalId: number, limit = 50): Contribution[] {
  return db
    .select()
    .from(goalContributions)
    .where(eq(goalContributions.goalId, goalId))
    .orderBy(desc(goalContributions.date), desc(goalContributions.id))
    .limit(limit)
    .all();
}

// ---------------------------------------------------------------- progress

export type GoalStatus = "complete" | "on-track" | "behind" | "overdue" | "open";

export interface GoalProgress {
  saved: number;
  remaining: number;
  /** Fraction of the target saved, capped at 1. */
  ratio: number;
  status: GoalStatus;
  /** What to save each month from now to hit the deadline; null without one, or once it's passed. */
  perMonthNeeded: number | null;
  /** When the goal completes at the recent saving rate; null when not saving. */
  projectedDate: string | null;
}

/**
 * Where a goal stands. On track means at least what saving evenly from `startDate`
 * to the deadline would have put aside by today.
 */
export function goalProgress(
  goal: { targetMinor: number; deadline: string | null },
  {
    saved,
    recentNet,
    startDate,
    today,
  }: { saved: number; recentNet: number; startDate: string; today: string },
): GoalProgress {
  const remaining = Math.max(goal.targetMinor - saved, 0);
  const ratio = Math.min(saved / goal.targetMinor, 1);
  const daysLeft = goal.deadline ? daysBetween(today, goal.deadline) : null;

  // Saving rate over the recent window (or since the start, if more recent).
  const windowDays = Math.max(1, Math.min(RATE_WINDOW_DAYS, daysBetween(startDate, today) + 1));
  const perDay = recentNet / windowDays;
  const projectedDate =
    remaining === 0 ? null : perDay > 0 ? addDays(today, Math.ceil(remaining / perDay)) : null;

  let status: GoalStatus;
  if (remaining === 0) status = "complete";
  else if (daysLeft === null) status = "open";
  else if (daysLeft < 0) status = "overdue";
  else {
    const total = Math.max(1, daysBetween(startDate, goal.deadline!));
    const elapsed = Math.min(Math.max(0, daysBetween(startDate, today)), total);
    status = saved * total >= goal.targetMinor * elapsed ? "on-track" : "behind";
  }

  let perMonthNeeded: number | null = null;
  if (remaining > 0 && daysLeft !== null && daysLeft >= 0) {
    perMonthNeeded =
      daysLeft < DAYS_PER_MONTH ? remaining : Math.round((remaining * DAYS_PER_MONTH) / daysLeft);
  }

  return { saved, remaining, ratio, status, perMonthNeeded, projectedDate };
}

export interface GoalView extends Goal {
  progress: GoalProgress;
  contributions: number;
}

export function listGoals(db: Db, today: string = todayIso()): GoalView[] {
  const since = addDays(today, -(RATE_WINDOW_DAYS - 1));
  const stats = new Map(
    db
      .select({
        goalId: goalContributions.goalId,
        saved: sum(goalContributions.amountMinor),
        count: sql<number>`count(*)`,
        first: sql<string>`min(${goalContributions.date})`,
      })
      .from(goalContributions)
      .groupBy(goalContributions.goalId)
      .all()
      .map((r) => [r.goalId, r]),
  );
  const recent = new Map(
    db
      .select({ goalId: goalContributions.goalId, net: sum(goalContributions.amountMinor) })
      .from(goalContributions)
      .where(gte(goalContributions.date, since))
      .groupBy(goalContributions.goalId)
      .all()
      .map((r) => [r.goalId, Number(r.net ?? 0)]),
  );

  return db
    .select()
    .from(goals)
    .orderBy(goals.archived, sql`${goals.deadline} is null`, goals.deadline, goals.name)
    .all()
    .map((goal) => {
      const s = stats.get(goal.id);
      const created = todayIso(goal.createdAt);
      return {
        ...goal,
        contributions: s ? Number(s.count) : 0,
        progress: goalProgress(goal, {
          saved: Number(s?.saved ?? 0),
          recentNet: recent.get(goal.id) ?? 0,
          startDate: s?.first && s.first < created ? s.first : created,
          today,
        }),
      };
    });
}
