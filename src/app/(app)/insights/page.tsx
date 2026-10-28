import type { Metadata } from "next";
import { InsightList } from "@/components/insight-list";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getDb } from "@/db";
import { requireSession } from "@/lib/auth/dal";
import { todayIso } from "@/lib/dates";
import { env } from "@/lib/env";
import { loadInsights } from "@/lib/insights/insights";

export const metadata: Metadata = { title: "Insights · Finance" };

export default async function InsightsPage() {
  await requireSession();
  const insights = loadInsights(getDb(), { today: todayIso(), base: env.BASE_CURRENCY });
  const groups = [
    ["Needs attention", insights.filter((i) => i.tone === "alert" || i.tone === "warn")],
    ["Going well", insights.filter((i) => i.tone === "good")],
    ["Good to know", insights.filter((i) => i.tone === "info")],
  ] as const;

  return (
    <main className="mx-auto w-full max-w-3xl p-4 sm:p-6">
      <PageHeader
        title="Insights"
        description="Patterns in your own numbers: budgets, trends, bills and goals. Worked out on your server; nothing is sent anywhere."
      />
      {insights.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Nothing to point out yet</CardTitle>
            <CardDescription>
              Insights compare months with each other, so they appear once you have a few months of
              transactions.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <div className="grid gap-4">
          {groups.map(([title, list]) =>
            list.length ? (
              <Card key={title}>
                <CardHeader>
                  <CardTitle>{title}</CardTitle>
                </CardHeader>
                <CardContent>
                  <InsightList insights={[...list]} />
                </CardContent>
              </Card>
            ) : null,
          )}
        </div>
      )}
    </main>
  );
}
