import Link from "next/link";

const TABS = [
  { href: "/savings", label: "Goals" },
  { href: "/savings/net-worth", label: "Net worth" },
] as const;

export function SavingsTabs({ current }: { current: (typeof TABS)[number]["href"] }) {
  return (
    <nav aria-label="Savings" className="mb-4 flex w-max gap-1 rounded-lg bg-muted p-1">
      {TABS.map(({ href, label }) => (
        <Link
          key={href}
          href={href}
          aria-current={href === current ? "page" : undefined}
          className="rounded-md px-3 py-1 text-sm text-muted-foreground transition-colors hover:text-foreground aria-[current=page]:bg-background aria-[current=page]:text-foreground aria-[current=page]:shadow-sm"
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
