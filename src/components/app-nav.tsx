"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { Ellipsis, LogOut, Wallet, type LucideIcon } from "lucide-react";
import { logoutAction } from "@/app/actions/session";
import { cn } from "@/lib/utils";
import { MORE_NAV, NAV } from "./nav-items";

/**
 * A dot that pulses on the clicked link until the next page arrives, so a slow connection
 * still gets instant feedback. Always rendered at a fixed size (only its opacity changes),
 * so nothing shifts.
 */
function PendingDot({ className }: { className?: string }) {
  const { pending } = useLinkStatus();
  return (
    <span
      aria-hidden
      className={cn(
        "size-1.5 rounded-full bg-primary opacity-0 transition-opacity",
        pending && "opacity-100 motion-safe:animate-pulse",
        className,
      )}
    />
  );
}

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

/** Left rail on md+ screens. */
export function SideNav() {
  const pathname = usePathname();
  return (
    <aside className="sticky top-0 hidden h-dvh w-56 shrink-0 flex-col border-r border-border bg-sidebar p-3 md:flex">
      <Link href="/" className="mb-4 flex items-center gap-2 px-2 py-1.5 font-semibold">
        <Wallet className="size-5 text-primary" aria-hidden />
        Finance
      </Link>
      <nav aria-label="Main" className="grid gap-1">
        {NAV.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            aria-current={isActive(pathname, href) ? "page" : undefined}
            className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground aria-[current=page]:bg-muted aria-[current=page]:font-medium aria-[current=page]:text-foreground"
          >
            <Icon className="size-4" aria-hidden />
            {label}
            <PendingDot className="ml-auto" />
          </Link>
        ))}
      </nav>
      <form action={logoutAction} className="mt-auto">
        <button
          type="submit"
          className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <LogOut className="size-4" aria-hidden />
          Log out
        </button>
      </form>
    </aside>
  );
}

/** Bottom tab bar on phones. */
export function BottomNav() {
  const pathname = usePathname();
  const tab = (href: string, label: string, Icon: LucideIcon, active: boolean) => (
    <Link
      key={href}
      href={href}
      aria-current={active ? "page" : undefined}
      className="relative flex flex-1 flex-col items-center gap-0.5 py-2 text-[0.7rem] text-muted-foreground aria-[current=page]:text-foreground"
    >
      <Icon className="size-5" aria-hidden />
      {label}
      <PendingDot className="absolute top-1.5 left-1/2 translate-x-3" />
    </Link>
  );
  const inMore = pathname === "/more" || MORE_NAV.some((n) => isActive(pathname, n.href));
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-40 flex border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
    >
      {NAV.filter((n) => n.phone).map((n) => tab(n.href, n.label, n.icon, isActive(pathname, n.href)))}
      {tab("/more", "More", Ellipsis, inMore)}
    </nav>
  );
}
