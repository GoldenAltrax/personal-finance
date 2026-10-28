import type { Metadata } from "next";
import { ArrowDownRight, ArrowUpRight, Pencil, Plus, RefreshCw } from "lucide-react";
import { NetWorthChart } from "@/components/charts/networth-chart";
import { CurrencyToggle } from "@/components/currency-toggle";
import { Kpi } from "@/components/kpi";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getDb } from "@/db";
import type { Currency } from "@/db/enums";
import { requireSession } from "@/lib/auth/dal";
import { addMonths, todayIso, ymOf } from "@/lib/dates";
import { env } from "@/lib/env";
import { formatMoney, otherCurrency } from "@/lib/money";
import { formatYm } from "@/lib/months";
import { loadNetWorth, type AccountBalance, type MaybeDual } from "@/lib/networth/networth";
import { cn } from "@/lib/utils";
import { SavingsTabs } from "../savings-tabs";
import { AccountDialog, BalancesDialog, type BalanceRow } from "./networth-dialogs";

export const metadata: Metadata = { title: "Net worth · Finance" };

const SHORT = new Intl.DateTimeFormat("en-US", { month: "short", year: "2-digit", timeZone: "UTC" });
/** Balances older than this many months are flagged as out of date. */
const STALE_MONTHS = 2;

const show = (v: number | null, cur: Currency, opts = {}) =>
  v === null ? "—" : formatMoney(v, cur, { whole: true, ...opts });

function Change({ value, cur, label }: { value: MaybeDual | null; cur: Currency; label: string }) {
  const v = value?.[cur];
  if (v === null || v === undefined || v === 0) return null;
  const up = v > 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <p className={cn("flex items-center gap-0.5 text-xs", up ? "text-emerald-500" : "text-red-500")}>
      <Icon className="size-3.5" aria-hidden />
      {formatMoney(Math.abs(v), cur, { whole: true })} {up ? "up" : "down"} {label}
    </p>
  );
}

function AccountRow({ b, cur, ym, base }: { b: AccountBalance; cur: Currency; ym: string; base: Currency }) {
  const stale = b.asOf < addMonths(ym, -STALE_MONTHS);
  const converted = b.value[cur];
  return (
    <li className="flex items-center gap-3 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{b.account.name}</p>
        <p className={cn("text-xs text-muted-foreground", stale && "text-amber-500")}>
          {stale ? `Not updated since ${formatYm(b.asOf)}` : `As of ${formatYm(b.asOf)}`}
        </p>
      </div>
      <div className="text-right tabular-nums">
        <p className="text-sm font-medium">{formatMoney(b.balance, b.account.currency, { whole: true })}</p>
        {b.account.currency !== cur && converted !== null ? (
          <p className="text-xs text-muted-foreground">≈ {formatMoney(converted, cur, { whole: true })}</p>
        ) : null}
      </div>
      <AccountDialog
        account={b.account}
        baseCurrency={base}
        trigger={
          <Button variant="ghost" size="icon-sm" aria-label={`Edit ${b.account.name}`}>
            <Pencil />
          </Button>
        }
      />
    </li>
  );
}

export default async function NetWorthPage({ searchParams }: PageProps<"/savings/net-worth">) {
  await requireSession();
  const db = getDb();
  const today = todayIso();
  const ym = ymOf(today);
  const base = env.BASE_CURRENCY;
  const sp = await searchParams;
  const cur: Currency = sp.cur === "USD" || sp.cur === "INR" ? sp.cur : base;
  const other = otherCurrency(cur);
  const nw = loadNetWorth(db, ym);

  const open = nw.accounts.filter((a) => !a.archived);
  const closed = nw.accounts.filter((a) => a.archived);
  const byId = new Map(nw.balances.map((b) => [b.account.id, b]));
  const unrecorded = open.filter((a) => !byId.has(a.id));
  const rows: BalanceRow[] = open.map((account) => {
    const b = byId.get(account.id);
    return { account, last: b ? { balance: b.balance, asOf: b.asOf, label: formatYm(b.asOf) } : null };
  });
  const months: [string, string][] = Array.from({ length: 12 }, (_, i) => {
    const m = addMonths(ym, -i);
    return [m, formatYm(m)];
  });
  const assets = nw.balances.filter((b) => b.account.type === "asset" && !b.account.archived);
  const liabilities = nw.balances.filter((b) => b.account.type === "liability" && !b.account.archived);

  const addAccount = (
    <AccountDialog
      baseCurrency={base}
      trigger={
        <Button variant="outline">
          <Plus /> Add account
        </Button>
      }
    />
  );
  const update = open.length ? (
    <BalancesDialog
      rows={rows}
      months={months}
      trigger={
        <Button>
          <RefreshCw /> Update balances
        </Button>
      }
    />
  ) : null;

  return (
    <main className="mx-auto w-full max-w-5xl p-4 sm:p-6">
      <PageHeader
        title="Net worth"
        description="What you own minus what you owe. Update balances whenever you like; each month uses the latest you've entered."
        actions={
          <>
            <CurrencyToggle cur={cur} hrefFor={(c) => `/savings/net-worth${c !== base ? `?cur=${c}` : ""}`} />
            {update}
          </>
        }
      />
      <SavingsTabs current="/savings/net-worth" />

      {nw.accounts.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Start with your accounts</CardTitle>
            <CardDescription>
              Add bank accounts, investments and property you own, and loans or card balances you owe. Then
              record their balances each month to see your net worth grow.
            </CardDescription>
          </CardHeader>
          <CardContent>{addAccount}</CardContent>
        </Card>
      ) : (
        <div className="grid gap-4">
          <section aria-label="Net worth totals" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="col-span-2 sm:col-span-1">
              <Kpi
                label="Net worth"
                value={show(nw.current.net[cur], cur)}
                sub={nw.current.net[other] === null ? undefined : show(nw.current.net[other], other)}
                tone={(nw.current.net[cur] ?? 0) < 0 ? "text-red-500" : undefined}
                extra={
                  <>
                    <Change value={nw.change.month} cur={cur} label="since last month" />
                    <Change value={nw.change.year} cur={cur} label="in a year" />
                  </>
                }
              />
            </div>
            <Kpi label="Assets" value={show(nw.current.assets[cur], cur)} />
            <Kpi label="Owed" value={show(nw.current.liabilities[cur], cur)} />
          </section>

          {nw.series.length > 1 ? (
            <Card>
              <CardHeader>
                <CardTitle>Over time</CardTitle>
                <CardDescription>
                  {formatYm(nw.series[0].ym)} to {formatYm(ym)}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <NetWorthChart
                  currency={cur}
                  data={nw.series
                    .filter((p) => p.net[cur] !== null)
                    .map((p) => ({
                      label: SHORT.format(new Date(`${p.ym}-01T00:00:00Z`)),
                      title: formatYm(p.ym),
                      net: p.net[cur]!,
                      assets: p.assets[cur]!,
                      liabilities: p.liabilities[cur]!,
                    }))}
                />
              </CardContent>
            </Card>
          ) : null}

          <div className="grid gap-4 md:grid-cols-2">
            {(
              [
                ["Assets", "What you own", assets, "asset"],
                ["Liabilities", "What you owe", liabilities, "liability"],
              ] as const
            ).map(([title, description, list, type]) => (
              <Card key={title}>
                <CardHeader>
                  <CardTitle>{title}</CardTitle>
                  <CardDescription>{description}</CardDescription>
                  <CardAction>
                    <AccountDialog
                      baseCurrency={base}
                      defaultType={type}
                      trigger={
                        <Button variant="ghost" size="icon-sm" aria-label={`Add ${type}`}>
                          <Plus />
                        </Button>
                      }
                    />
                  </CardAction>
                </CardHeader>
                <CardContent>
                  {list.length ? (
                    <ul className="divide-y divide-border">
                      {list.map((b) => (
                        <AccountRow key={b.account.id} b={b} cur={cur} ym={ym} base={base} />
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-muted-foreground">None yet.</p>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>

          {unrecorded.length ? (
            <p className="text-sm text-muted-foreground">
              No balance yet for {unrecorded.map((a) => a.name).join(", ")}. Use Update balances to add one.
            </p>
          ) : null}

          {closed.length ? (
            <section className="grid gap-2">
              <h2 className="text-sm font-medium text-muted-foreground">Closed accounts</h2>
              <ul className="flex flex-wrap gap-2">
                {closed.map((a) => (
                  <li key={a.id}>
                    <AccountDialog
                      account={a}
                      baseCurrency={base}
                      trigger={
                        <Button variant="outline" size="sm">
                          {a.name}
                        </Button>
                      }
                    />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      )}
    </main>
  );
}
