/**
 * Transaction list filters, parsed from and written back to the URL. Imported by the
 * filter bar in the browser, so it's deliberately free of zod (which would add ~30 KB).
 */
import { TXN_KINDS, type TxnKind } from "@/db/enums";
import { isYm } from "@/lib/dates";

const SEARCH_MAX = 100;
const PAGE_MAX = 1_000_000;

export interface TransactionFilters {
  /** "YYYY-MM", or "all" for every month. */
  month: string;
  q?: string;
  kind?: TxnKind;
  category?: number;
  /** A payment method id, or "none" for transactions without one. */
  method?: number | "none";
  tag?: number;
  page: number;
}

export type SearchParams = Record<string, string | string[] | undefined>;

/** A positive whole number, or undefined. */
function positiveInt(v: string | undefined, max = Number.MAX_SAFE_INTEGER): number | undefined {
  if (!v || !/^\d{1,16}$/.test(v.trim())) return undefined;
  const n = Number(v);
  return n >= 1 && n <= max ? n : undefined;
}

/** Filters from the URL. Anything malformed is ignored rather than erroring. */
export function parseFilters(params: SearchParams, currentYm: string): TransactionFilters {
  const get = (k: string) => {
    const v = params[k];
    const first = Array.isArray(v) ? v[0] : v;
    return first === "" ? undefined : first;
  };
  const month = get("month");
  const q = get("q")?.trim();
  const kind = get("kind");
  const method = get("method");
  return {
    month: month && (month === "all" || isYm(month)) ? month : currentYm,
    q: q && q.length <= SEARCH_MAX ? q : undefined,
    kind: (TXN_KINDS as readonly string[]).includes(kind ?? "") ? (kind as TxnKind) : undefined,
    category: positiveInt(get("category")),
    method: method === "none" ? "none" : positiveInt(method),
    tag: positiveInt(get("tag")),
    page: positiveInt(get("page"), PAGE_MAX) ?? 1,
  };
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
