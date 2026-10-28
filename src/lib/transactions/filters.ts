/** Transaction list filters, parsed from and written back to the URL. Safe to import in client components. */
import { z } from "zod";
import { TXN_KINDS } from "@/db/enums";
import { isYm } from "@/lib/dates";

const SEARCH_MAX = 100;

/** Filters from the URL. Anything malformed is ignored rather than erroring. */
const filtersSchema = z.object({
  month: z
    .string()
    .refine((v) => v === "all" || isYm(v))
    .optional()
    .catch(undefined),
  q: z.string().trim().max(SEARCH_MAX).optional().catch(undefined),
  kind: z.enum(TXN_KINDS).optional().catch(undefined),
  category: z.coerce.number().int().positive().optional().catch(undefined),
  method: z
    .union([z.literal("none"), z.coerce.number().int().positive()])
    .optional()
    .catch(undefined),
  tag: z.coerce.number().int().positive().optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(1_000_000).optional().catch(undefined),
});

export type TransactionFilters = Omit<z.output<typeof filtersSchema>, "month" | "page"> & {
  /** "YYYY-MM", or "all" for every month. */
  month: string;
  page: number;
};

export type SearchParams = Record<string, string | string[] | undefined>;

export function parseFilters(params: SearchParams, currentYm: string): TransactionFilters {
  const first = Object.fromEntries(
    Object.entries(params).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v === "" ? undefined : v]),
  );
  const parsed = filtersSchema.parse(first);
  return { ...parsed, q: parsed.q || undefined, month: parsed.month ?? currentYm, page: parsed.page ?? 1 };
}

/** Filters back to a query string, dropping defaults. */
export function filtersToQuery(f: Partial<TransactionFilters>, currentYm: string): string {
  const params = new URLSearchParams();
  if (f.month && f.month !== currentYm) params.set("month", f.month);
  if (f.q) params.set("q", f.q);
  if (f.kind) params.set("kind", f.kind);
  if (f.category) params.set("category", String(f.category));
  if (f.method) params.set("method", String(f.method));
  if (f.tag) params.set("tag", String(f.tag));
  if (f.page && f.page > 1) params.set("page", String(f.page));
  const s = params.toString();
  return s ? `?${s}` : "";
}
