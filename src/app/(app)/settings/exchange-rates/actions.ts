"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { formFields, runAction, type ActionState } from "@/lib/action-state";
import { requireSession } from "@/lib/auth/dal";
import { todayIso } from "@/lib/dates";
import { env } from "@/lib/env";
import { deleteManualRate, resolveRate, saveManualRate } from "@/lib/fx-rates";
import { runFormAction } from "@/lib/flash";

function done() {
  revalidatePath("/", "layout");
}

export async function saveManualRateAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireSession();
  const result = await runAction(() => saveManualRate(getDb(), formFields(formData, ["date", "rate"])));
  if (result.ok) done();
  return result;
}

export async function deleteManualRateAction(formData: FormData): Promise<void> {
  await requireSession();
  await runFormAction(() => deleteManualRate(getDb(), String(formData.get("date"))));
  done();
}

export async function fetchTodayRateAction(): Promise<ActionState> {
  await requireSession();
  const result = await runAction(() => resolveRate(getDb(), todayIso(), { autoFetch: env.FX_AUTO_FETCH }));
  if (result.ok) done();
  return result;
}
