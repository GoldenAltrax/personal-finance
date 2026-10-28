import { Lock, LockOpen } from "lucide-react";
import { setMonthLockAction } from "@/app/actions/months";
import { Button } from "@/components/ui/button";
import { formatYm } from "@/lib/months";

/** Shown on past months: lock state plus a one-click toggle. */
export function LockBanner({ ym, locked }: { ym: string; locked: boolean }) {
  const Icon = locked ? Lock : LockOpen;
  return (
    <form
      action={setMonthLockAction}
      className="flex flex-wrap items-center gap-2 rounded-xl bg-muted/60 px-3 py-2 text-sm"
    >
      <Icon className="size-4 text-muted-foreground" aria-hidden />
      <span className="flex-1">
        {locked
          ? `${formatYm(ym)} is locked. Past months are read-only so history doesn't change by accident.`
          : `${formatYm(ym)} is unlocked for editing.`}
      </span>
      <input type="hidden" name="ym" value={ym} />
      <input type="hidden" name="unlocked" value={locked ? "true" : "false"} />
      <Button type="submit" size="sm" variant="outline">
        {locked ? "Unlock" : "Lock again"}
      </Button>
    </form>
  );
}
