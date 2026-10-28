import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getDb } from "@/db";
import { requireSession } from "@/lib/auth/dal";
import { env } from "@/lib/env";
import { listMappings } from "@/lib/import/import";
import { listCategories } from "@/lib/reference/categories";
import { listPaymentMethods } from "@/lib/reference/payment-methods";
import { ImportWizard } from "./import-wizard";

export const metadata: Metadata = { title: "Import CSV · Finance" };

export default async function ImportPage() {
  await requireSession();
  const db = getDb();
  const categories = listCategories(db)
    .filter((c) => !c.archived)
    .map(({ id, name, kind }) => ({ id, name, kind }));
  const methods = listPaymentMethods(db)
    .filter((m) => !m.archived)
    .map(({ id, name }) => ({ id, name }));
  const hasBoth = categories.some((c) => c.kind === "expense") && categories.some((c) => c.kind === "income");

  return (
    <main className="mx-auto w-full max-w-3xl p-4 sm:p-6">
      <PageHeader
        title="Import a CSV"
        description="Choose a file, match its columns, check the rows, then import."
      />
      {hasBoth ? (
        <ImportWizard
          categories={categories}
          methods={methods}
          mappings={listMappings(db)}
          baseCurrency={env.BASE_CURRENCY}
        />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Add an expense and an income category first</CardTitle>
          </CardHeader>
          <CardContent>
            <Link href="/settings/categories" className={buttonVariants()}>
              Set up categories
            </Link>
          </CardContent>
        </Card>
      )}
    </main>
  );
}
