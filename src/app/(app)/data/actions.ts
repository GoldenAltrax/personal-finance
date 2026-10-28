"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { formId } from "@/lib/action-state";
import { requireSession } from "@/lib/auth/dal";
import { UserError } from "@/lib/errors";
import { env } from "@/lib/env";
import { fetchUsdInrRange } from "@/lib/fx-api";
import {
  commitImport,
  deleteMapping,
  planImport,
  undoImport,
  type ImportPlan,
  type PlannedRow,
} from "@/lib/import/import";
import { runFormAction } from "@/lib/flash";

export type PlanSummary = Pick<ImportPlan, "counts"> & {
  /** The rows worth showing: problems first, then a sample of what will be added. */
  rows: PlannedRow[];
};

type Result<T> = ({ ok: true } & T) | { ok?: false; error: string };

async function attempt<T>(fn: () => Promise<T> | T): Promise<Result<T>> {
  try {
    return { ok: true, ...(await fn()) };
  } catch (err) {
    if (err instanceof UserError) return { error: err.message };
    throw err;
  }
}

/** Check every row without saving anything. */
export async function previewImportAction(
  csvText: unknown,
  mapping: unknown,
): Promise<Result<{ plan: PlanSummary }>> {
  await requireSession();
  return attempt(() => {
    const plan = planImport(getDb(), csvText, mapping);
    const pick = (status: PlannedRow["status"], n: number) =>
      plan.rows.filter((r) => r.status === status).slice(0, n);
    return {
      plan: {
        counts: plan.counts,
        rows: [
          ...pick("error", 50),
          ...pick("possible-duplicate", 50),
          ...pick("duplicate", 20),
          ...pick("ready", 30),
        ].sort((a, b) => a.line - b.line),
      },
    };
  });
}

export async function commitImportAction(
  csvText: unknown,
  mapping: unknown,
  options: unknown,
): Promise<Result<{ imported: number; skipped: number; importId: number }>> {
  await requireSession();
  // Server-action arguments come straight from the request, so don't trust their shape.
  const o: { filename?: unknown; includePossibleDuplicates?: unknown; saveAs?: unknown } =
    options && typeof options === "object" ? options : {};
  const result = await attempt(() =>
    commitImport(getDb(), csvText, mapping, {
      filename: typeof o.filename === "string" ? o.filename : "import.csv",
      includePossibleDuplicates: o.includePossibleDuplicates === true,
      saveAs: typeof o.saveAs === "string" ? o.saveAs : null,
      fetchRange: env.FX_AUTO_FETCH ? (start, end) => fetchUsdInrRange(start, end) : undefined,
    }),
  );
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function undoImportAction(formData: FormData): Promise<void> {
  await requireSession();
  await runFormAction(() => undoImport(getDb(), formId(formData)));
  revalidatePath("/", "layout");
}

export async function deleteMappingAction(formData: FormData): Promise<void> {
  await requireSession();
  await runFormAction(() => deleteMapping(getDb(), formId(formData)));
  revalidatePath("/data");
}
