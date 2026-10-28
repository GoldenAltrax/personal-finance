/**
 * Subscription costs: recurring rules flagged as subscriptions, normalised to a
 * monthly and yearly cost in both currencies (at the latest exchange rate).
 */
import type { Currency } from "@/db/enums";
import { addDays } from "@/lib/dates";
import { convert, otherCurrency } from "@/lib/money";
import type { RuleView } from "./recurring";
import { timesPerYear } from "./schedule";

type Maybe = Record<Currency, number | null>;

export interface SubscriptionItem {
  rule: RuleView;
  /** Cost per month and per year in both currencies; the other currency is null without a rate. */
  monthly: Maybe;
  yearly: Maybe;
  /** Share of the total yearly cost (active subscriptions only). */
  share: number;
  renewsSoon: boolean;
}

export interface SubscriptionSummary {
  active: SubscriptionItem[];
  paused: SubscriptionItem[];
  /** Totals of active subscriptions. Null in a currency when a conversion needs a missing rate. */
  totals: { monthly: Maybe; yearly: Maybe; count: number };
  /** Active subscriptions renewing within SOON_DAYS. */
  renewingSoon: number;
}

export const SOON_DAYS = 7;

/** Amount per year for a rule, in its own currency (minor units, rounded). */
export function yearlyCost(rule: Pick<RuleView, "amountMinor" | "frequency" | "interval">): number {
  return Math.round(rule.amountMinor * timesPerYear(rule));
}

export function summarizeSubscriptions(
  rules: readonly RuleView[],
  { today, rate, sortBy }: { today: string; rate: number | null; sortBy: Currency },
): SubscriptionSummary {
  const soonUntil = addDays(today, SOON_DAYS);
  const both = (minor: number, from: Currency): Maybe => {
    const to = otherCurrency(from);
    return { [from]: minor, [to]: rate === null ? null : convert(minor, from, to, rate) } as Maybe;
  };

  const items = rules
    .filter((r) => r.isSubscription && r.kind === "expense")
    .map((rule) => {
      const yearly = yearlyCost(rule);
      return {
        rule,
        yearly: both(yearly, rule.currency),
        monthly: both(Math.round(yearly / 12), rule.currency),
        share: 0,
        renewsSoon: rule.active && rule.nextRunDate <= soonUntil,
      };
    });

  const active = items.filter((i) => i.rule.active);
  const sum = (pick: (i: SubscriptionItem) => number | null): number | null => {
    let total = 0;
    for (const i of active) {
      const v = pick(i);
      if (v === null) return null;
      total += v;
    }
    return total;
  };
  const yearlyTotal: Maybe = {
    INR: sum((i) => i.yearly.INR),
    USD: sum((i) => i.yearly.USD),
  };
  const monthlyTotal = { INR: sum((i) => i.monthly.INR), USD: sum((i) => i.monthly.USD) };

  // Shares and sorting need one currency every item can be expressed in.
  const key: Currency = yearlyTotal[sortBy] !== null ? sortBy : (active[0]?.rule.currency ?? sortBy);
  const total = yearlyTotal[key];
  for (const i of active) i.share = total ? (i.yearly[key] ?? 0) / total : 0;
  const byCost = (a: SubscriptionItem, b: SubscriptionItem) =>
    (b.yearly[key] ?? 0) - (a.yearly[key] ?? 0) || a.rule.name.localeCompare(b.rule.name);

  return {
    active: active.sort(byCost),
    paused: items.filter((i) => !i.rule.active).sort(byCost),
    totals: { monthly: monthlyTotal, yearly: yearlyTotal, count: active.length },
    renewingSoon: active.filter((i) => i.renewsSoon).length,
  };
}
