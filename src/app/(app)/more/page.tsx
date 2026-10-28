import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, LogOut } from "lucide-react";
import { logoutAction } from "@/app/actions/session";
import { MORE_NAV } from "@/components/nav-items";
import { PageHeader } from "@/components/page-header";
import { requireSession } from "@/lib/auth/dal";

export const metadata: Metadata = { title: "More · Finance" };

/** Phone-only menu for the sections that don't fit in the bottom bar. */
export default async function MorePage() {
  await requireSession();
  return (
    <main className="mx-auto w-full max-w-xl p-4 sm:p-6">
      <PageHeader title="More" />
      <ul className="divide-y divide-border overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10">
        {MORE_NAV.map(({ href, label, description, icon: Icon }) => (
          <li key={href}>
            <Link href={href} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/50">
              <Icon className="size-5 text-muted-foreground" aria-hidden />
              <span className="grid flex-1">
                <span className="text-sm font-medium">{label}</span>
                <span className="text-xs text-muted-foreground">{description}</span>
              </span>
              <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        ))}
        <li>
          <form action={logoutAction}>
            <button
              type="submit"
              className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-muted/50"
            >
              <LogOut className="size-5 text-muted-foreground" aria-hidden />
              <span className="text-sm font-medium">Log out</span>
            </button>
          </form>
        </li>
      </ul>
    </main>
  );
}
