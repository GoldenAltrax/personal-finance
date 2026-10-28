"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { runAction, type ActionState } from "@/lib/action-state";
import { requireSession } from "@/lib/auth/dal";
import { copyPreviousMonthBudgets, setMonthBudgets } from "@/lib/budgets/budgets";
import { prevYm, todayIso } from "@/lib/dates";
import { env } from "@/lib/env";
import { resolveRate } from "@/lib/fx-rates";
import { formatYm } from "@/lib/months";

function done() {
  // Budgets feed the dashboard and history too.
  revalidatePath("/", "layout");
}

/** Save every budget row in the editor at once (parallel categoryId / amount / currency fields). */
export async function saveBudgetsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireSession();
  const amounts = formData.getAll("amount");
  const currencies = formData.getAll("currency");
  const entries = formData.getAll("categoryId").map((categoryId, i) => ({
    categoryId,
    amount: amounts[i],
    currency: currencies[i],
  }));
  const result = await runAction(async () => {
    const db = getDb();
    // Budgets in the other currency are totalled at the month's rate, so make sure one exists.
    if (
      entries.some((e) => typeof e.amount === "string" && e.amount.trim() && e.currency !== env.BASE_CURRENCY)
    ) {
      await resolveRate(db, todayIso(), { autoFetch: env.FX_AUTO_FETCH });
    }
    setMonthBudgets(db, String(formData.get("ym")), entries);
  });
  if (result.ok) done();
  return result;
}

export async function copyLastMonthAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireSession();
  const ym = String(formData.get("ym"));
  const result = await runAction(() => {
    const added = copyPreviousMonthBudgets(getDb(), ym);
    return {
      message: added
        ? `Copied ${added} budget${added === 1 ? "" : "s"} from ${formatYm(prevYm(ym))}.`
        : `Every budget from ${formatYm(prevYm(ym))} is already set.`,
    };
  });
  if (result.ok) done();
  return result;
}
