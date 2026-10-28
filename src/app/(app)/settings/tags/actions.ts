"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { requireSession } from "@/lib/auth/dal";
import { formFields, formId, runAction, type ActionState } from "@/lib/action-state";
import { createTag, deleteTag, renameTag } from "@/lib/reference/tags";
import { runFormAction } from "@/lib/flash";

function done() {
  revalidatePath("/", "layout");
}

export async function createTagAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireSession();
  const result = await runAction(() => createTag(getDb(), formFields(formData, ["name"])));
  if (result.ok) done();
  return result;
}

export async function renameTagAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireSession();
  const result = await runAction(() => renameTag(getDb(), formId(formData), formFields(formData, ["name"])));
  if (result.ok) done();
  return result;
}

export async function deleteTagAction(formData: FormData): Promise<void> {
  await requireSession();
  await runFormAction(() => deleteTag(getDb(), formId(formData)));
  done();
}
