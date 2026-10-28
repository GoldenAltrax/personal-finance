"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { formFields, formId, runAction, type ActionState } from "@/lib/action-state";
import { requireSession } from "@/lib/auth/dal";
import {
  CONTRIBUTION_FIELDS,
  GOAL_FIELDS,
  addContribution,
  createGoal,
  deleteContribution,
  deleteGoal,
  setGoalArchived,
  updateGoal,
} from "@/lib/goals/goals";
import { runFormAction } from "@/lib/flash";

function done() {
  revalidatePath("/", "layout");
}

/** Create when there's no id, otherwise update. */
export async function saveGoalAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireSession();
  const result = await runAction(() => {
    const fields = formFields(formData, GOAL_FIELDS);
    if (formData.has("id")) updateGoal(getDb(), formId(formData), fields);
    else createGoal(getDb(), fields);
  });
  if (result.ok) done();
  return result;
}

export async function archiveGoalAction(formData: FormData): Promise<void> {
  await requireSession();
  await runFormAction(() => setGoalArchived(getDb(), formId(formData), formData.get("archived") === "true"));
  done();
}

export async function deleteGoalAction(formData: FormData): Promise<void> {
  await requireSession();
  await runFormAction(() => deleteGoal(getDb(), formId(formData)));
  done();
}

export async function addContributionAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireSession();
  const result = await runAction(() =>
    addContribution(getDb(), formId(formData, "goalId"), formFields(formData, CONTRIBUTION_FIELDS)),
  );
  if (result.ok) done();
  return result;
}

export async function deleteContributionAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireSession();
  const result = await runAction(() => deleteContribution(getDb(), formId(formData)));
  if (result.ok) done();
  return result;
}
