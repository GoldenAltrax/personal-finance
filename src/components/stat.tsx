import type { Currency } from "@/db/enums";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";

/** A small figure tile: base-currency amount, with the other currency underneath when known. */
export function Stat({
  label,
  minor,
  base,
  other,
  tone,
}: {
  label: string;
  minor: Record<Currency, number>;
  base: Currency;
  other: Currency | null;
  tone?: "good" | "warn" | "bad";
}) {
  return (
    <div className="min-w-0 rounded-xl bg-card p-3 ring-1 ring-foreground/10">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p
        className={cn(
          "text-base font-semibold tabular-nums [overflow-wrap:anywhere] sm:text-lg",
          tone === "good" && "text-emerald-500",
          tone === "warn" && "text-amber-500",
          tone === "bad" && "text-red-500",
        )}
      >
        {formatMoney(minor[base], base, { whole: true })}
      </p>
      {other ? (
        <p className="text-xs text-muted-foreground tabular-nums">
          {formatMoney(minor[other], other, { whole: true })}
        </p>
      ) : null}
    </div>
  );
}
