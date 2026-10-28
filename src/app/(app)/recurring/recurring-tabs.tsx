import Link from "next/link";

const TABS = [
  { href: "/recurring", label: "All recurring" },
  { href: "/recurring/subscriptions", label: "Subscriptions" },
] as const;

export function RecurringTabs({ current }: { current: (typeof TABS)[number]["href"] }) {
  return (
    <nav aria-label="Recurring" className="mb-4 flex w-max gap-1 rounded-lg bg-muted p-1">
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
