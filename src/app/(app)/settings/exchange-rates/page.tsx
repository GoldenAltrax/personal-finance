import type { Metadata } from "next";
import { ConfirmButton } from "@/components/forms";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getDb } from "@/db";
import { requireSession } from "@/lib/auth/dal";
import { todayIso } from "@/lib/dates";
import { env } from "@/lib/env";
import { formatDate } from "@/lib/format";
import { formatRate } from "@/lib/fx";
import { listRates } from "@/lib/fx-rates";
import { deleteManualRateAction } from "./actions";
import { FetchNowButton, ManualRateForm } from "./rate-forms";

export const metadata: Metadata = { title: "Exchange rates · Finance" };

export default async function ExchangeRatesPage() {
  await requireSession();
  const rates = listRates(getDb(), { limit: 60 });

  return (
    <>
      <PageHeader
        title="Exchange rates"
        description="Every transaction keeps the USD→INR rate for its date, so it can be shown in both currencies."
      />
      <div className="grid gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Automatic rates {env.FX_AUTO_FETCH ? "on" : "off"}</CardTitle>
            <CardDescription>
              {env.FX_AUTO_FETCH
                ? "Daily ECB reference rates come from Frankfurter the first time a date is needed. Only the date is sent. Set FX_AUTO_FETCH=false in .env to turn this off."
                : "FX_AUTO_FETCH is false, so nothing is fetched. New transactions use the closest rate saved below, or one you type in."}
            </CardDescription>
          </CardHeader>
          {env.FX_AUTO_FETCH ? (
            <CardContent>
              <FetchNowButton />
            </CardContent>
          ) : null}
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Set a rate</CardTitle>
            <CardDescription>
              A manual rate replaces the ECB rate for that date and is never overwritten. Transactions already
              saved keep the rate they were saved with.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ManualRateForm today={todayIso()} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Saved rates</CardTitle>
          </CardHeader>
          <CardContent>
            {rates.length === 0 ? (
              <p className="text-sm text-muted-foreground">No rates saved yet.</p>
            ) : (
              <ul className="divide-y divide-border">
                {rates.map((r) => (
                  <li key={r.date} className="flex items-center gap-3 py-2 text-sm">
                    <span className="w-28 text-muted-foreground">{formatDate(r.date)}</span>
                    <span className="flex-1 font-medium tabular-nums">₹{formatRate(r.usdInrMicro)}</span>
                    {r.source === "manual" ? (
                      <form action={deleteManualRateAction} className="flex items-center gap-2">
                        <Badge variant="secondary">Manual</Badge>
                        <input type="hidden" name="date" value={r.date} />
                        <ConfirmButton>Remove</ConfirmButton>
                      </form>
                    ) : (
                      <Badge variant="outline">ECB</Badge>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
