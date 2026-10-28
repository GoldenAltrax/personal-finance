import Link from "next/link";
import { Check } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/** Shown once an import has been saved. */
export function ImportDone({ imported, skipped }: { imported: number; skipped: number }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Check className="size-5 text-emerald-500" aria-hidden /> Added {imported} transaction
          {imported === 1 ? "" : "s"}
        </CardTitle>
        <CardDescription>
          {skipped ? `${skipped} row${skipped === 1 ? " was" : "s were"} skipped. ` : ""}
          You can undo this import from Import &amp; export.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-2">
        <Link href="/transactions?month=all" className={buttonVariants()}>
          View transactions
        </Link>
        <Link href="/data" className={buttonVariants({ variant: "outline" })}>
          Import &amp; export
        </Link>
      </CardContent>
    </Card>
  );
}
