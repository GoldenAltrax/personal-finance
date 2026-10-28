import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getDb } from "@/db";
import { requireSession } from "@/lib/auth/dal";
import { listSessions } from "@/lib/auth/sessions";
import { logoutEverywhereAction, revokeSessionAction } from "@/app/actions/session";

export const metadata: Metadata = { title: "Sessions · Finance" };

const fmt = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });

function describeAgent(ua: string | null): string {
  if (!ua) return "Unknown device";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /Chrome\//.test(ua)
      ? "Chrome"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Safari\//.test(ua)
          ? "Safari"
          : "Browser";
  const os = /iPhone|iPad/.test(ua)
    ? "iOS"
    : /Android/.test(ua)
      ? "Android"
      : /Mac OS X/.test(ua)
        ? "macOS"
        : /Windows/.test(ua)
          ? "Windows"
          : /Linux/.test(ua)
            ? "Linux"
            : "";
  return os ? `${browser} on ${os}` : browser;
}

export default async function SecurityPage() {
  const current = await requireSession();
  const sessions = listSessions(getDb(), current.userId);

  return (
    <>
      <PageHeader title="Sessions" description="Everywhere you're signed in." />
      <Card>
        <CardHeader>
          <CardTitle>Signed-in devices</CardTitle>
          <CardDescription>Sessions end after 7 days of inactivity and always after 30 days.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          <ul className="divide-y divide-border">
            {sessions.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="truncate font-medium">
                    {describeAgent(s.userAgent)}
                    {s.id === current.id ? (
                      <span className="ml-2 rounded bg-primary/15 px-1.5 py-0.5 text-xs text-primary">
                        This device
                      </span>
                    ) : null}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    Last active {fmt.format(s.lastSeenAt)} · signed in {fmt.format(s.createdAt)}
                    {s.ip ? ` · ${s.ip}` : ""}
                  </p>
                </div>
                <form action={revokeSessionAction}>
                  <input type="hidden" name="id" value={s.id} />
                  <Button type="submit" size="sm" variant="outline">
                    {s.id === current.id ? "Log out" : "Revoke"}
                  </Button>
                </form>
              </li>
            ))}
          </ul>
          <form action={logoutEverywhereAction} className="grid gap-2">
            <Button type="submit" variant="destructive" className="w-full sm:w-auto sm:justify-self-start">
              Log out everywhere
            </Button>
            <p className="text-sm text-muted-foreground">
              Also forgets trusted devices. Browsers you&apos;ve signed in on before can still sign in while
              the account is locked after failed attempts; this makes them start over.
            </p>
          </form>
        </CardContent>
      </Card>
    </>
  );
}
