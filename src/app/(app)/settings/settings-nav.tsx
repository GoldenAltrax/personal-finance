"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/settings/categories", label: "Categories" },
  { href: "/settings/payment-methods", label: "Payment methods" },
  { href: "/settings/tags", label: "Tags" },
  { href: "/settings/exchange-rates", label: "Exchange rates" },
  { href: "/settings/backups", label: "Backups" },
  { href: "/settings/security", label: "Sessions" },
];

export function SettingsNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Settings" className="-mx-4 mb-5 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <div className="flex w-max gap-1 rounded-lg bg-muted p-1">
        {TABS.map(({ href, label }) => (
          <Link
            key={href}
            href={href}
            aria-current={pathname === href ? "page" : undefined}
            className="rounded-md px-3 py-1 text-sm whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground aria-[current=page]:bg-background aria-[current=page]:text-foreground aria-[current=page]:shadow-sm"
          >
            {label}
          </Link>
        ))}
      </div>
    </nav>
  );
}
