"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { requireSession } from "@/lib/auth/dal";
import { formFields, formId, runAction, type ActionState } from "@/lib/action-state";
import {
  addDefaultPaymentMethods,
  createPaymentMethod,
  deletePaymentMethod,
  renamePaymentMethod,
  setPaymentMethodArchived,
} from "@/lib/reference/payment-methods";
import { runFormAction } from "@/lib/flash";

function done() {
  revalidatePath("/", "layout");
}

export async function createPaymentMethodAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireSession();
  const result = await runAction(() => createPaymentMethod(getDb(), formFields(formData, ["name"])));
  if (result.ok) done();
  return result;
}

export async function renamePaymentMethodAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireSession();
  const result = await runAction(() =>
    renamePaymentMethod(getDb(), formId(formData), formFields(formData, ["name"])),
  );
  if (result.ok) done();
  return result;
}

export async function archivePaymentMethodAction(formData: FormData): Promise<void> {
  await requireSession();
  await runFormAction(() =>
    setPaymentMethodArchived(getDb(), formId(formData), formData.get("archived") === "true"),
  );
  done();
}

export async function deletePaymentMethodAction(formData: FormData): Promise<void> {
  await requireSession();
  await runFormAction(() => deletePaymentMethod(getDb(), formId(formData)));
  done();
}

export async function addDefaultPaymentMethodsAction(): Promise<void> {
  await requireSession();
  addDefaultPaymentMethods(getDb());
  done();
}
