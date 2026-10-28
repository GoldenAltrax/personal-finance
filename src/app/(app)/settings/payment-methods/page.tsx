import type { Metadata } from "next";
import { Archive, ArchiveRestore } from "lucide-react";
import { AddNameForm, ConfirmButton, RenameDialog } from "@/components/forms";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { getDb } from "@/db";
import { requireSession } from "@/lib/auth/dal";
import { PAYMENT_METHOD_NAME_MAX, listPaymentMethodsWithUsage } from "@/lib/reference/payment-methods";
import {
  addDefaultPaymentMethodsAction,
  archivePaymentMethodAction,
  createPaymentMethodAction,
  deletePaymentMethodAction,
  renamePaymentMethodAction,
} from "./actions";

export const metadata: Metadata = { title: "Payment methods · Finance" };

export default async function PaymentMethodsPage() {
  await requireSession();
  const methods = listPaymentMethodsWithUsage(getDb());

  return (
    <>
      <PageHeader title="Payment methods" description="How you paid: cash, UPI, a specific card…" />
      <Card>
        <CardContent className="grid gap-4">
          <AddNameForm
            action={createPaymentMethodAction}
            label="Add"
            placeholder="e.g. HDFC credit card"
            maxLength={PAYMENT_METHOD_NAME_MAX}
          />
          {methods.length === 0 ? (
            <form action={addDefaultPaymentMethodsAction} className="flex flex-wrap items-center gap-3">
              <p className="text-sm text-muted-foreground">
                No payment methods yet. Add Cash, UPI, Debit card, Credit card and Bank transfer?
              </p>
              <Button type="submit" variant="outline" size="sm">
                Add suggestions
              </Button>
            </form>
          ) : (
            <ul className="divide-y divide-border">
              {methods.map((m) => {
                const used = m.transactionCount + m.ruleCount;
                return (
                  <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-2 truncate font-medium">
                        {m.name}
                        {m.archived ? <Badge variant="secondary">Archived</Badge> : null}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {m.transactionCount
                          ? `${m.transactionCount} transaction${m.transactionCount === 1 ? "" : "s"}`
                          : "Unused"}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <RenameDialog
                        action={renamePaymentMethodAction}
                        id={m.id}
                        name={m.name}
                        title="Rename payment method"
                        maxLength={PAYMENT_METHOD_NAME_MAX}
                      />
                      <form action={archivePaymentMethodAction} className="flex items-center gap-1">
                        <input type="hidden" name="id" value={m.id} />
                        <input type="hidden" name="archived" value={m.archived ? "false" : "true"} />
                        <Button type="submit" variant="ghost" size="sm">
                          {m.archived ? <ArchiveRestore /> : <Archive />}
                          {m.archived ? "Restore" : "Archive"}
                        </Button>
                        {used === 0 ? (
                          <ConfirmButton formAction={deletePaymentMethodAction}>Delete</ConfirmButton>
                        ) : null}
                      </form>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </>
  );
}
