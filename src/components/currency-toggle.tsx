import Link from "next/link";
import { CURRENCIES, type Currency } from "@/db/enums";

/** ₹ INR / $ USD switch. Links, so the choice lives in the URL and works without JavaScript. */
export function CurrencyToggle({ cur, hrefFor }: { cur: Currency; hrefFor: (c: Currency) => string }) {
  return (
    <nav aria-label="Display currency" className="flex rounded-lg bg-muted p-1 text-sm">
      {CURRENCIES.map((c) => (
        <Link
          key={c}
          href={hrefFor(c)}
          aria-current={c === cur ? "true" : undefined}
          className="rounded-md px-2.5 py-1 text-muted-foreground aria-[current=true]:bg-background aria-[current=true]:text-foreground aria-[current=true]:shadow-sm"
        >
          {c === "INR" ? "₹ INR" : "$ USD"}
        </Link>
      ))}
    </nav>
  );
}
