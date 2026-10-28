import { z } from "zod";
import { UserError } from "./errors";

/** Result of a form action, for useActionState. `at` changes on every success. */
export type ActionState = { ok?: boolean; error?: string; message?: string; at?: number };
export type FormAction = (prev: ActionState, formData: FormData) => Promise<ActionState>;

/**
 * Run a mutation, mapping UserErrors to a message for the form. Anything else is a real bug and rethrows.
 * Return `{ message }` from `fn` to show a success message.
 */
export async function runAction(fn: () => unknown): Promise<ActionState> {
  try {
    const result = await fn();
    const message =
      result && typeof result === "object" && "message" in result && typeof result.message === "string"
        ? result.message
        : undefined;
    return { ok: true, at: Date.now(), ...(message ? { message } : {}) };
  } catch (err) {
    if (err instanceof UserError) return { error: err.message };
    throw err;
  }
}

const idSchema = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER);

/** Read a positive integer id from a form field. */
export function formId(formData: FormData, field = "id"): number {
  const parsed = idSchema.safeParse(formData.get(field));
  if (!parsed.success) throw new UserError("Invalid request.");
  return parsed.data;
}

/** FormData to a plain object of string fields (files are dropped). */
export function formFields(formData: FormData, names: readonly string[]): Record<string, string | undefined> {
  return Object.fromEntries(
    names.map((n) => {
      const v = formData.get(n);
      return [n, typeof v === "string" ? v : undefined];
    }),
  );
}
