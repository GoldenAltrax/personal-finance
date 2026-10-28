"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { requireSession } from "@/lib/auth/dal";
import { formFields, formId, runAction, type ActionState } from "@/lib/action-state";
import {
  addDefaultCategories,
  createCategory,
  deleteCategory,
  moveCategory,
  setCategoryArchived,
  updateCategory,
} from "@/lib/reference/categories";
import { runFormAction } from "@/lib/flash";

const FIELDS = ["name", "kind", "color", "icon"] as const;

function done() {
  // Categories show up on nearly every page.
  revalidatePath("/", "layout");
}

/** Create when there's no id, otherwise update. */
export async function saveCategoryAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireSession();
  const result = await runAction(() => {
    const fields = formFields(formData, FIELDS);
    if (formData.has("id")) updateCategory(getDb(), formId(formData), fields);
    else createCategory(getDb(), fields);
  });
  if (result.ok) done();
  return result;
}

export async function deleteCategoryAction(formData: FormData): Promise<void> {
  await requireSession();
  await runFormAction(() => deleteCategory(getDb(), formId(formData)));
  done();
}

export async function archiveCategoryAction(formData: FormData): Promise<void> {
  await requireSession();
  await runFormAction(() =>
    setCategoryArchived(getDb(), formId(formData), formData.get("archived") === "true"),
  );
  done();
}

export async function moveCategoryAction(formData: FormData): Promise<void> {
  await requireSession();
  const direction = formData.get("direction") === "up" ? "up" : "down";
  await runFormAction(() => moveCategory(getDb(), formId(formData), direction));
  done();
}

export async function addDefaultCategoriesAction(): Promise<void> {
  await requireSession();
  addDefaultCategories(getDb());
  done();
}
