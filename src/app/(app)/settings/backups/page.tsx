import type { Metadata } from "next";
import { Download } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireSession } from "@/lib/auth/dal";
import { KEEP_DAILY_DAYS, KEEP_MANUAL, KEEP_UPGRADE, KEEP_MONTHLY, listBackups } from "@/lib/backup/backup";
import { backupDir } from "@/lib/backup/location";
import { todayIso } from "@/lib/dates";
import { formatDate } from "@/lib/format";
import { BackupNowButton } from "./backup-now";

export const metadata: Metadata = { title: "Backups · Finance" };

const TIME = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });
const size = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

export default async function BackupsPage() {
  await requireSession();
  const dir = backupDir();
  const files = listBackups(dir);
  const today = todayIso();
  const latest = files[0];

  return (
    <>
      <PageHeader
        title="Backups"
        description="A copy of your database is saved every day. Download one to keep somewhere else too."
      />
      <div className="grid gap-4">
        <Card>
          <CardHeader>
            <CardTitle>
              {latest
                ? `Last backup ${latest.date === today ? "today" : formatDate(latest.date)}`
                : "No backups yet"}
            </CardTitle>
            <CardDescription>
              Saved in <code className="rounded bg-muted px-1 py-0.5 text-xs">{dir}</code>. Daily backups are
              kept for {KEEP_DAILY_DAYS} days plus one a month for {KEEP_MONTHLY} months; the {KEEP_MANUAL}{" "}
              newest manual ones are kept, plus the {KEEP_UPGRADE} latest taken just before an app update
              changed the database. Each is checked before it&apos;s saved.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <BackupNowButton />
          </CardContent>
        </Card>

        {files.length ? (
          <Card>
            <CardHeader>
              <CardTitle>Saved backups</CardTitle>
              <CardDescription>
                To restore one, stop the app and replace the database file with it (see the README).
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="divide-y divide-border">
                {files.map((f) => (
                  <li key={f.name} className="flex items-center gap-3 py-2 text-sm">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">
                        {formatDate(f.date)} · {TIME.format(f.createdAt)}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {f.name} · {size(f.size)}
                      </p>
                    </div>
                    <Badge variant={f.kind === "manual" ? "secondary" : "outline"}>{f.kind}</Badge>
                    <a
                      href={`/api/backup?name=${encodeURIComponent(f.name)}`}
                      download
                      className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
                      aria-label={`Download ${f.name}`}
                    >
                      <Download />
                    </a>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </>
  );
}
