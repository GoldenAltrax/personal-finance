"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { formFields, formId, runAction, type ActionState } from "@/lib/action-state";
import { requireSession } from "@/lib/auth/dal";
import { todayIso, ymOf } from "@/lib/dates";
import {
  ACCOUNT_FIELDS,
  createAccount,
  deleteAccount,
  setAccountClosed,
  setBalances,
  updateAccount,
} from "@/lib/networth/networth";
import { runFormAction } from "@/lib/flash";

function done() {
  revalidatePath("/", "layout");
}

/** Create when there's no id, otherwise update. */
export async function saveAccountAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireSession();
  const result = await runAction(() => {
    const fields = formFields(formData, ACCOUNT_FIELDS);
    if (formData.has("id")) updateAccount(getDb(), formId(formData), fields);
    else createAccount(getDb(), fields);
  });
  if (result.ok) done();
  return result;
}

export async function closeAccountAction(formData: FormData): Promise<void> {
  await requireSession();
  await runFormAction(() =>
    setAccountClosed(getDb(), formId(formData), formData.get("closed") === "true", ymOf(todayIso())),
  );
  done();
}

export async function deleteAccountAction(formData: FormData): Promise<void> {
  await requireSession();
  await runFormAction(() => deleteAccount(getDb(), formId(formData)));
  done();
}

/** Save every balance in the editor at once (parallel accountId / balance fields). */
export async function saveBalancesAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireSession();
  const balances = formData.getAll("balance");
  const entries = formData.getAll("accountId").map((accountId, i) => ({ accountId, balance: balances[i] }));
  const result = await runAction(() => {
    const saved = setBalances(getDb(), String(formData.get("ym")), entries);
    return { message: saved ? undefined : "Nothing changed: every balance was left empty." };
  });
  if (result.ok) done();
  return result;
}
