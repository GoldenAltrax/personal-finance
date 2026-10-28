"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { formFields, formId, runAction, type ActionState } from "@/lib/action-state";
import { requireSession } from "@/lib/auth/dal";
import { todayIso } from "@/lib/dates";
import { env } from "@/lib/env";
import { resolveRate } from "@/lib/fx-rates";
import { runRecurringJob } from "@/lib/jobs/scheduler";
import {
  RECURRING_FIELDS,
  createRule,
  deleteRule,
  markOccurrencePaid,
  setRuleActive,
  skipOccurrence,
  updateRule,
} from "@/lib/recurring/recurring";
import { runFormAction } from "@/lib/flash";

function done() {
  revalidatePath("/", "layout");
}

/** Create when there's no id, otherwise update. Anything due today is added straight away. */
export async function saveRuleAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireSession();
  const result = await runAction(() => {
    const fields = formFields(formData, RECURRING_FIELDS);
    const today = todayIso();
    if (formData.has("id")) updateRule(getDb(), formId(formData), fields, { today });
    else createRule(getDb(), fields, { today });
  });
  if (result.ok) {
    await runRecurringJob();
    done();
  }
  return result;
}

export async function deleteRuleAction(formData: FormData): Promise<void> {
  await requireSession();
  await runFormAction(() => deleteRule(getDb(), formId(formData)));
  done();
}

export async function setRuleActiveAction(formData: FormData): Promise<void> {
  await requireSession();
  await runFormAction(() =>
    setRuleActive(getDb(), formId(formData), formData.get("active") === "true", { today: todayIso() }),
  );
  await runRecurringJob();
  done();
}

export async function markPaidAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireSession();
  const db = getDb();
  const result = await runAction(() =>
    markOccurrencePaid(
      db,
      formId(formData),
      { date: String(formData.get("date")), amount: formData.get("amount") },
      { today: todayIso(), rateFor: (date) => resolveRate(db, date, { autoFetch: env.FX_AUTO_FETCH }) },
    ),
  );
  if (result.ok) done();
  return result;
}

export async function skipOccurrenceAction(formData: FormData): Promise<void> {
  await requireSession();
  await runFormAction(() => skipOccurrence(getDb(), formId(formData), String(formData.get("date"))));
  done();
}
