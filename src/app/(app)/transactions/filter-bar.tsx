"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";
import { NativeSelect } from "@/components/native-select";
import { Input } from "@/components/ui/input";
import { filtersToQuery, type TransactionFilters } from "@/lib/transactions/filters";
import { cn } from "@/lib/utils";
import { isTypingTarget } from "./add-transaction";
import type { TxnOptions } from "./types";

/**
 * Search and filters. Changes update the URL (so filtered views can be bookmarked);
 * without JavaScript it still works as a plain GET form.
 */
export function FilterBar({
  filters,
  currentYm,
  options,
}: {
  filters: TransactionFilters;
  currentYm: string;
  options: Pick<TxnOptions, "categories" | "paymentMethods" | "tags">;
}) {
  const router = useRouter();
  const [q, setQ] = useState(filters.q ?? "");
  const [pending, startTransition] = useTransition();
  const searchRef = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const navigate = (patch: Partial<TransactionFilters>) => {
    clearTimeout(timer.current);
    const next = { ...filters, q: q.trim() || undefined, ...patch, page: 1 };
    startTransition(() =>
      router.replace(`/transactions${filtersToQuery(next, currentYm)}`, { scroll: false }),
    );
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "/" && !isTypingTarget(e)) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const active = !!(filters.q || filters.kind || filters.category || filters.method || filters.tag);
  const expense = options.categories.filter((c) => c.kind === "expense");
  const income = options.categories.filter((c) => c.kind === "income");

  return (
    <form
      method="get"
      action="/transactions"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        navigate({});
      }}
      className={cn(
        "grid grid-cols-2 gap-2 transition-opacity lg:grid-cols-[2fr_1fr_1fr_1fr_1fr_auto]",
        pending && "opacity-70",
      )}
    >
      {filters.month !== currentYm ? <input type="hidden" name="month" value={filters.month} /> : null}
      <div className="relative col-span-2 lg:col-span-1">
        <Search
          className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          ref={searchRef}
          type="search"
          name="q"
          aria-label="Search transactions"
          aria-keyshortcuts="/"
          placeholder="Search notes, tags, amounts…"
          autoComplete="off"
          maxLength={100}
          value={q}
          onChange={(e) => {
            const value = e.target.value;
            setQ(value);
            clearTimeout(timer.current);
            timer.current = setTimeout(() => navigate({ q: value.trim() || undefined }), 300);
          }}
          className="pl-8"
        />
      </div>
      {/* One swipeable row on phones; separate grid cells from lg up. */}
      <div className="col-span-2 -mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] sm:-mx-6 sm:px-6 lg:contents">
        <NativeSelect
          className={SELECT}
          name="kind"
          aria-label="Type"
          value={filters.kind ?? ""}
          onChange={(e) => navigate({ kind: (e.target.value || undefined) as TransactionFilters["kind"] })}
        >
          <option value="">All types</option>
          <option value="expense">Expenses</option>
          <option value="income">Income</option>
        </NativeSelect>
        <NativeSelect
          className={SELECT}
          name="category"
          aria-label="Category"
          value={filters.category ?? ""}
          onChange={(e) => navigate({ category: Number(e.target.value) || undefined })}
        >
          <option value="">All categories</option>
          <CategoryGroup label="Expenses" items={expense} />
          <CategoryGroup label="Income" items={income} />
        </NativeSelect>
        <NativeSelect
          className={SELECT}
          name="method"
          aria-label="Payment method"
          value={filters.method ?? ""}
          onChange={(e) =>
            navigate({
              method: e.target.value === "none" ? "none" : Number(e.target.value) || undefined,
            })
          }
        >
          <option value="">All methods</option>
          <option value="none">No method</option>
          {options.paymentMethods.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          className={SELECT}
          name="tag"
          aria-label="Tag"
          value={filters.tag ?? ""}
          onChange={(e) => navigate({ tag: Number(e.target.value) || undefined })}
        >
          <option value="">All tags</option>
          {options.tags.map((t) => (
            <option key={t.id} value={t.id}>
              #{t.name}
            </option>
          ))}
        </NativeSelect>
      </div>
      {/* Out of flow, so it doesn't take a grid cell. Lets Enter apply filters without JavaScript. */}
      <button type="submit" className="sr-only">
        Apply filters
      </button>
      {active ? (
        <Link
          href={`/transactions${filtersToQuery({ month: filters.month }, currentYm)}`}
          onClick={() => setQ("")}
          className="col-span-2 inline-flex items-center gap-1 justify-self-start text-sm text-muted-foreground hover:text-foreground lg:col-span-1 lg:self-center"
        >
          <X className="size-4" aria-hidden /> Clear
        </Link>
      ) : null}
    </form>
  );
}

/** Fixed width while the selects scroll sideways on phones; grid cells from lg up. */
const SELECT = "w-40 shrink-0 lg:w-auto";

function CategoryGroup({ label, items }: { label: string; items: TxnOptions["categories"] }) {
  return items.length ? (
    <optgroup label={label}>
      {items.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
          {c.archived ? " (archived)" : ""}
        </option>
      ))}
    </optgroup>
  ) : null;
}
