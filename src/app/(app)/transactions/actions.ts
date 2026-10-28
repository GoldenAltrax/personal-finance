"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { formFields, formId, runAction, type ActionState } from "@/lib/action-state";
import { requireSession } from "@/lib/auth/dal";
import { env } from "@/lib/env";
import { resolveRate } from "@/lib/fx-rates";
import {
  TRANSACTION_FIELDS,
  createTransaction,
  deleteTransaction,
  updateTransaction,
  type TransactionDeps,
} from "@/lib/transactions/transactions";
import { runFormAction } from "@/lib/flash";

function deps(): TransactionDeps {
  const db = getDb();
  return { rateFor: (date) => resolveRate(db, date, { autoFetch: env.FX_AUTO_FETCH }) };
}

function done() {
  // Transactions feed the dashboard, budgets and history as well as this page.
  revalidatePath("/", "layout");
}

/** Create when there's no id, otherwise update. */
export async function saveTransactionAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireSession();
  const result = await runAction(async () => {
    const fields = formFields(formData, TRANSACTION_FIELDS);
    if (formData.has("id")) await updateTransaction(getDb(), formId(formData), fields, deps());
    else await createTransaction(getDb(), fields, deps());
  });
  if (result.ok) done();
  return result;
}

export async function deleteTransactionAction(formData: FormData): Promise<void> {
  await requireSession();
  await runFormAction(() => deleteTransaction(getDb(), formId(formData)));
  done();
}
