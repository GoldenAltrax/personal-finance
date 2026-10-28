/**
 * Sample data for `npm run seed:demo`: twelve months up to today of a believable
 * household in India (salary in rupees, some freelance income and subscriptions
 * in dollars). Generation is deterministic for a given seed and end date, so
 * the demo looks the same every time and tests can pin it.
 *
 * Only ever written to the demo database (see scripts/seed-demo.ts).
 */
import { sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import {
  budgets,
  categories,
  fxRates,
  paymentMethods,
  tags,
  transactionTags,
  transactions,
  type Currency,
  type TxnKind,
} from "@/db/schema";
import { addDays, addMonths, daysInMonth, monthBounds, parseYm, ymOf, ymRange } from "@/lib/dates";
import { addDefaultCategories } from "@/lib/reference/categories";
import { addDefaultPaymentMethods } from "@/lib/reference/payment-methods";
import { addContribution, createGoal } from "@/lib/goals/goals";
import { createAccount, setBalances } from "@/lib/networth/networth";
import { createRule } from "@/lib/recurring/recurring";

export const DEMO_SEED = 20261027;
export const DEMO_MONTHS = 12;

/** Small, fast, seedable PRNG (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    /** Integer in [min, max]. */
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    pick: <T>(items: readonly T[]) => items[Math.floor(next() * items.length)],
    chance: (p: number) => next() < p,
  };
}

export interface DemoTxn {
  date: string;
  kind: TxnKind;
  category: string;
  /** Minor units. */
  amount: number;
  currency: Currency;
  method: string | null;
  note: string | null;
  tags: string[];
}

export interface DemoRule {
  name: string;
  kind: TxnKind;
  category: string;
  amount: string;
  currency: Currency;
  method: string;
  frequency: "weekly" | "monthly" | "yearly";
  startDate: string;
  autoPost: boolean;
  isSubscription: boolean;
}

export interface DemoGoal {
  input: { name: string; target: string; currency: Currency; deadline: string; color: string; icon: string };
  /** Signed major-unit amounts by date (negative = withdrawal). */
  contributions: { date: string; amount: number }[];
}

export interface DemoAccount {
  name: string;
  type: "asset" | "liability";
  currency: Currency;
  /** Balance per month (major units); months without one carry the last balance forward. */
  balances: { ym: string; balance: number }[];
}

export interface DemoData {
  today: string;
  accounts: DemoAccount[];
  goals: DemoGoal[];
  months: string[];
  recurring: DemoRule[];
  rates: { date: string; usdInrMicro: number }[];
  transactions: DemoTxn[];
  budgets: { ym: string; category: string; amount: number }[];
  extraPaymentMethods: string[];
}

const BUDGETS: Record<string, number> = {
  Rent: 32_000,
  Groceries: 14_000,
  "Dining out": 8_000,
  Transport: 7_500,
  Utilities: 4_000,
  "Phone & internet": 2_000,
  Shopping: 8_000,
  Entertainment: 3_000,
  Subscriptions: 4_000,
  "Personal care": 2_500,
  Health: 3_000,
};

const GROCERS = ["BigBasket", "Blinkit", "Zepto", "Nature's Basket", "Local kirana", "DMart"];
const RESTAURANTS = [
  "Swiggy order",
  "Zomato order",
  "Toit",
  "Truffles",
  "Meghana Foods",
  "Third Wave Coffee",
  "Chai Point",
];
const RIDES = ["Uber", "Ola", "Rapido", "Metro card top-up", "Petrol"];
const SHOPS = ["Amazon", "Myntra", "Decathlon", "IKEA", "Croma", "Nykaa"];

export function generateDemoData({ today, seed = DEMO_SEED }: { today: string; seed?: number }): DemoData {
  const r = rng(seed);
  const endYm = ymOf(today);
  const months = ymRange(addMonths(endYm, -(DEMO_MONTHS - 1)), endYm);
  const txns: DemoTxn[] = [];
  const rupees = (n: number) => Math.round(n * 100);

  // Daily USD→INR series on business days: a gentle random walk around ₹94.
  const rates: DemoData["rates"] = [];
  let rate = 93.2;
  for (let d = monthBounds(months[0]).start; d <= today; d = addDays(d, 1)) {
    const weekday = new Date(`${d}T00:00:00Z`).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    rate = Math.min(97, Math.max(91, rate + (r.next() - 0.47) * 0.18));
    rates.push({ date: d, usdInrMicro: Math.round(rate * 10_000) * 100 });
  }

  // An 8% raise from the April inside the window.
  const aprilIndex = months.findIndex((m) => parseYm(m).month === 4);

  for (const [index, ym] of months.entries()) {
    const { year, month } = parseYm(ym);
    const lastDay = ym === endYm ? Number(today.slice(8, 10)) : daysInMonth(year, month);
    const day = (n: number) => `${ym}-${String(Math.min(Math.max(n, 1), lastDay)).padStart(2, "0")}`;
    const has = (n: number) => n <= lastDay;
    const add = (t: Omit<DemoTxn, "tags" | "currency" | "method" | "note"> & Partial<DemoTxn>) =>
      txns.push({ currency: "INR", method: null, note: null, tags: [], ...t });

    // Income: salary with a raise in April, freelance in dollars, quarterly interest.
    if (has(1)) {
      const raise = index >= aprilIndex ? 1.08 : 1;
      add({
        date: day(1),
        kind: "income",
        category: "Salary",
        amount: rupees(185_000 * raise),
        method: "Bank transfer",
        note: "Salary",
      });
    }
    if (index % 3 === 1 && has(18)) {
      add({
        date: day(18),
        kind: "income",
        category: "Freelance",
        amount: rupees(r.int(350, 900)),
        currency: "USD",
        method: "Bank transfer",
        note: "Client invoice",
        tags: ["work"],
      });
    }
    if (month % 3 === 0 && has(28)) {
      add({
        date: day(28),
        kind: "income",
        category: "Interest & dividends",
        amount: rupees(r.int(1_800, 4_500)),
        method: "Bank transfer",
        note: "Savings interest",
      });
    }

    // Fixed costs.
    if (has(3))
      add({
        date: day(3),
        kind: "expense",
        category: "Rent",
        amount: rupees(32_000),
        method: "Bank transfer",
        note: "Rent",
      });
    if (has(6)) {
      const summer = [4, 5, 6].includes(month);
      add({
        date: day(6),
        kind: "expense",
        category: "Utilities",
        amount: rupees(summer ? r.int(3_600, 5_200) : r.int(1_700, 2_900)) + r.int(0, 99),
        method: "UPI",
        note: "BESCOM electricity",
      });
    }
    if (has(9))
      add({
        date: day(9),
        kind: "expense",
        category: "Phone & internet",
        amount: rupees(1_199),
        method: "Credit card",
        note: "ACT Fibernet",
      });
    if (has(12))
      add({
        date: day(12),
        kind: "expense",
        category: "Phone & internet",
        amount: rupees(599),
        method: "UPI",
        note: "Jio postpaid",
      });
    if (has(5))
      add({
        date: day(5),
        kind: "expense",
        category: "Subscriptions",
        amount: rupees(649),
        method: "HDFC credit card",
        note: "Netflix",
      });
    if (has(14))
      add({
        date: day(14),
        kind: "expense",
        category: "Subscriptions",
        amount: rupees(119),
        method: "HDFC credit card",
        note: "Spotify",
      });
    if (has(20))
      add({
        date: day(20),
        kind: "expense",
        category: "Subscriptions",
        amount: 2_000,
        currency: "USD",
        method: "HDFC credit card",
        note: "ChatGPT Plus",
      });
    if (has(22))
      add({
        date: day(22),
        kind: "expense",
        category: "Subscriptions",
        amount: 299,
        currency: "USD",
        method: "HDFC credit card",
        note: "iCloud+",
      });

    // Day-to-day spending.
    for (let i = 0, n = r.int(6, 9); i < n; i++) {
      const d = r.int(1, 28);
      if (!has(d)) continue;
      add({
        date: day(d),
        kind: "expense",
        category: "Groceries",
        amount: rupees(r.int(400, 2_500)) + r.int(0, 99),
        method: r.pick(["UPI", "UPI", "Cash", "Debit card"]),
        note: r.pick(GROCERS),
      });
    }
    for (let i = 0, n = r.int(4, 8); i < n; i++) {
      const d = r.int(1, 28);
      if (!has(d)) continue;
      add({
        date: day(d),
        kind: "expense",
        category: "Dining out",
        amount: rupees(r.int(250, 1_500)),
        method: r.pick(["UPI", "HDFC credit card"]),
        note: r.pick(RESTAURANTS),
        tags: r.chance(0.15) ? ["work"] : [],
      });
    }
    for (let i = 0, n = r.int(8, 12); i < n; i++) {
      const d = r.int(1, 28);
      if (!has(d)) continue;
      const note = r.pick(RIDES);
      add({
        date: day(d),
        kind: "expense",
        category: "Transport",
        amount: rupees(note === "Petrol" ? r.int(1_500, 3_000) : r.int(90, 650)),
        method: note === "Petrol" ? "Credit card" : "UPI",
        note,
      });
    }
    const festive = month === 10 || month === 11; // Diwali
    for (let i = 0, n = festive ? r.int(3, 4) : r.int(1, 3); i < n; i++) {
      const d = r.int(1, 28);
      if (!has(d)) continue;
      add({
        date: day(d),
        kind: "expense",
        category: "Shopping",
        amount: rupees(festive ? r.int(1_500, 5_500) : r.int(600, 4_000)),
        method: "HDFC credit card",
        note: r.pick(SHOPS),
        tags: festive ? ["diwali"] : [],
      });
    }
    if (festive && has(15)) {
      add({
        date: day(15),
        kind: "expense",
        category: "Gifts",
        amount: rupees(r.int(5_000, 12_000)),
        method: "UPI",
        note: "Diwali gifts",
        tags: ["diwali", "family"],
      });
    }
    if (r.chance(0.7) && has(16))
      add({
        date: day(16),
        kind: "expense",
        category: "Entertainment",
        amount: rupees(r.int(400, 1_800)),
        method: "UPI",
        note: r.pick(["BookMyShow", "Bowling", "Concert tickets"]),
      });
    if (has(24))
      add({
        date: day(24),
        kind: "expense",
        category: "Personal care",
        amount: rupees(r.int(500, 2_200)),
        method: "UPI",
        note: r.pick(["Haircut", "Salon", "Pharmacy"]),
      });
    if (r.chance(0.4) && has(11))
      add({
        date: day(11),
        kind: "expense",
        category: "Health",
        amount: rupees(r.int(600, 4_500)),
        method: "Debit card",
        note: r.pick(["Doctor visit", "Lab tests", "Pharmacy"]),
      });
    if (r.chance(0.25) && has(26))
      add({
        date: day(26),
        kind: "income",
        category: "Refunds",
        amount: rupees(r.int(300, 2_500)),
        method: "UPI",
        note: "Amazon refund",
      });

    // One-offs that give the year some shape.
    if (month === 3 && has(10))
      add({
        date: day(10),
        kind: "expense",
        category: "Insurance",
        amount: rupees(28_400),
        method: "Bank transfer",
        note: "Health insurance premium",
      });
    if (month === 7 && has(8))
      add({
        date: day(8),
        kind: "expense",
        category: "Education",
        amount: 19_900,
        currency: "USD",
        method: "HDFC credit card",
        note: "Online course",
        tags: ["work"],
      });
    if (month === 12) {
      const trip = [
        { d: 20, category: "Travel", amount: 18_600, note: "Flights to Goa" },
        { d: 21, category: "Travel", amount: 22_400, note: "Hotel, 3 nights" },
        { d: 22, category: "Dining out", amount: 4_800, note: "Beach shack dinner" },
        { d: 23, category: "Transport", amount: 2_400, note: "Scooter rental" },
      ];
      for (const t of trip) {
        if (has(t.d))
          add({
            date: day(t.d),
            kind: "expense",
            category: t.category,
            amount: rupees(t.amount),
            method: "HDFC credit card",
            note: t.note,
            tags: ["goa trip"],
          });
      }
    }
  }

  const walk = (
    name: string,
    type: DemoAccount["type"],
    currency: Currency,
    start: number,
    step: (balance: number) => number,
    recorded: (index: number) => boolean = () => true,
  ): DemoAccount => {
    let balance = start;
    const balances: DemoAccount["balances"] = [];
    months.forEach((ym, i) => {
      if (i > 0) balance = step(balance);
      if (recorded(i)) balances.push({ ym, balance: Math.round(balance) });
    });
    return { name, type, currency, balances };
  };

  const rule = (
    name: string,
    category: string,
    amount: string,
    day: string,
    o: Partial<DemoRule> = {},
  ): DemoRule => ({
    name,
    kind: "expense",
    category,
    amount,
    currency: "INR",
    method: "HDFC credit card",
    frequency: "monthly",
    startDate: `${months[0]}-${day}`,
    autoPost: true,
    isSubscription: false,
    ...o,
  });

  return {
    months,
    rates,
    transactions: txns.sort((a, b) => a.date.localeCompare(b.date)),
    budgets: months.flatMap((ym) =>
      Object.entries(BUDGETS).map(([category, amount]) => ({ ym, category, amount: rupees(amount) })),
    ),
    extraPaymentMethods: ["HDFC credit card"],
    today,
    accounts: [
      walk("HDFC savings", "asset", "INR", 2_40_000, (b) => b + r.int(8_000, 30_000)),
      walk("Mutual funds", "asset", "INR", 8_00_000, (b) => b * (1 + (r.next() - 0.4) * 0.06) + 15_000),
      // Updated every few months, so the latest balance is carried forward in between.
      walk(
        "US brokerage",
        "asset",
        "USD",
        12_000,
        (b) => b * (1 + (r.next() - 0.4) * 0.08),
        (i) => i % 4 === 0,
      ),
      walk("Car loan", "liability", "INR", 4_50_000, (b) => Math.max(0, b - 12_500)),
      walk("Credit card", "liability", "INR", 42_000, () => r.int(25_000, 65_000)),
    ],
    goals: [
      {
        input: {
          name: "Emergency fund",
          target: "300000",
          currency: "INR",
          deadline: "2027-06-30",
          color: "#22c55e",
          icon: "shield-check",
        },
        contributions: [
          ...months.map((ym) => ({ date: `${ym}-02`, amount: 15_000 })).filter((c) => c.date <= today),
          { date: `${months[6]}-18`, amount: -12_000 }, // car repair
        ],
      },
      {
        input: {
          name: "New laptop",
          target: "1800",
          currency: "USD",
          deadline: "2027-03-31",
          color: "#3b82f6",
          icon: "laptop",
        },
        contributions: months
          .slice(-5)
          .map((ym) => ({ date: `${ym}-19`, amount: 150 }))
          .filter((c) => c.date <= today),
      },
      {
        input: {
          name: "Europe trip",
          target: "400000",
          currency: "INR",
          deadline: "",
          color: "#06b6d4",
          icon: "plane",
        },
        contributions: months
          .slice(-3)
          .map((ym) => ({ date: `${ym}-25`, amount: 10_000 }))
          .filter((c) => c.date <= today),
      },
    ],
    // Rules matching the regular items above; they pick up from the next due date.
    recurring: [
      rule("Salary", "Salary", "199800", "01", { kind: "income", method: "Bank transfer" }),
      rule("Rent", "Rent", "32000", "03", { method: "Bank transfer" }),
      rule("Electricity", "Utilities", "2600", "06", { method: "UPI", autoPost: false }),
      rule("ACT Fibernet", "Phone & internet", "1199", "09", { method: "Credit card" }),
      rule("Jio postpaid", "Phone & internet", "599", "12", { method: "UPI" }),
      rule("Netflix", "Subscriptions", "649", "05", { isSubscription: true }),
      rule("Spotify", "Subscriptions", "119", "14", { isSubscription: true }),
      rule("ChatGPT Plus", "Subscriptions", "20", "20", { currency: "USD", isSubscription: true }),
      rule("iCloud+", "Subscriptions", "2.99", "22", { currency: "USD", isSubscription: true }),
      rule("Health insurance", "Insurance", "28400", "10", {
        method: "Bank transfer",
        frequency: "yearly",
        startDate: `${months.find((m) => m.endsWith("-03")) ?? months[0]}-10`,
      }),
    ],
  };
}

export class DemoSeedError extends Error {}

/**
 * Write the demo data into an empty database. Refuses to touch one that already
 * has categories or transactions, so it can never mix into real data.
 */
export function seedDemoData(
  db: Db,
  data: DemoData,
): {
  accounts: number;
  goals: number;
  transactions: number;
  budgets: number;
  rates: number;
  recurring: number;
} {
  const used = db.get<{ n: number }>(
    sql`select (select count(*) from ${transactions}) + (select count(*) from ${categories}) as n`,
  );
  if (used && used.n > 0) {
    throw new DemoSeedError(
      "This database already has data. The demo seed only fills an empty demo database.",
    );
  }

  return db.transaction((tx) => {
    addDefaultCategories(tx);
    addDefaultPaymentMethods(tx);
    for (const name of data.extraPaymentMethods) tx.insert(paymentMethods).values({ name }).run();

    const catId = new Map(
      tx
        .select()
        .from(categories)
        .all()
        .map((c) => [`${c.kind}:${c.name}`, c.id]),
    );
    const methodId = new Map(
      tx
        .select()
        .from(paymentMethods)
        .all()
        .map((m) => [m.name, m.id]),
    );
    const tagId = new Map<string, number>();
    const rateOn = new Map(data.rates.map((p) => [p.date, p.usdInrMicro]));
    const sortedRates = data.rates;
    const rateFor = (date: string) => {
      if (rateOn.has(date)) return rateOn.get(date)!;
      // Weekends use the previous business day's rate.
      const prior = sortedRates.findLast((p) => p.date <= date) ?? sortedRates[0];
      return prior.usdInrMicro;
    };

    const now = new Date();
    for (const p of data.rates) {
      tx.insert(fxRates)
        .values({ date: p.date, usdInrMicro: p.usdInrMicro, source: "manual", fetchedAt: now })
        .run();
    }

    for (const t of data.transactions) {
      const categoryId = catId.get(`${t.kind}:${t.category}`);
      if (!categoryId) throw new Error(`Demo data uses an unknown category: ${t.kind} ${t.category}`);
      const row = tx
        .insert(transactions)
        .values({
          date: t.date,
          kind: t.kind,
          amountMinor: t.amount,
          currency: t.currency,
          fxRateMicro: rateFor(t.date),
          categoryId,
          paymentMethodId: t.method ? (methodId.get(t.method) ?? null) : null,
          note: t.note,
        })
        .returning({ id: transactions.id })
        .get();
      for (const name of t.tags) {
        let id = tagId.get(name);
        if (id === undefined) {
          id = tx.insert(tags).values({ name }).returning({ id: tags.id }).get().id;
          tagId.set(name, id);
        }
        tx.insert(transactionTags).values({ transactionId: row.id, tagId: id }).run();
      }
    }

    for (const b of data.budgets) {
      tx.insert(budgets)
        .values({
          ym: b.ym,
          categoryId: catId.get(`expense:${b.category}`)!,
          amountMinor: b.amount,
          currency: "INR",
        })
        .run();
    }

    for (const r of data.recurring) {
      createRule(
        tx,
        {
          ...r,
          categoryId: String(catId.get(`${r.kind}:${r.category}`)),
          paymentMethodId: String(methodId.get(r.method) ?? ""),
          interval: "1",
          endDate: "",
          note: "",
          autoPost: r.autoPost ? "on" : "",
          isSubscription: r.isSubscription ? "on" : "",
        },
        // Start after today: this month's occurrences are already in the sample transactions.
        { today: addDays(data.today, 1) },
      );
    }

    for (const a of data.accounts) {
      const account = createAccount(tx, { name: a.name, type: a.type, currency: a.currency });
      for (const b of a.balances)
        setBalances(tx, b.ym, [{ accountId: String(account.id), balance: String(b.balance) }]);
    }

    for (const g of data.goals) {
      const goal = createGoal(tx, g.input);
      for (const c of g.contributions) {
        addContribution(tx, goal.id, {
          amount: String(Math.abs(c.amount)),
          direction: c.amount < 0 ? "withdraw" : "add",
          date: c.date,
        });
      }
    }

    return {
      accounts: data.accounts.length,
      goals: data.goals.length,
      transactions: data.transactions.length,
      budgets: data.budgets.length,
      rates: data.rates.length,
      recurring: data.recurring.length,
    };
  });
}
