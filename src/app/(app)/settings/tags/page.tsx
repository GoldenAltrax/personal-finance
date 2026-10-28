import type { Metadata } from "next";
import { AddNameForm, ConfirmButton, RenameDialog } from "@/components/forms";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { getDb } from "@/db";
import { requireSession } from "@/lib/auth/dal";
import { TAG_NAME_MAX, listTagsWithUsage } from "@/lib/reference/tags";
import { createTagAction, deleteTagAction, renameTagAction } from "./actions";

export const metadata: Metadata = { title: "Tags · Finance" };

export default async function TagsPage() {
  await requireSession();
  const tags = listTagsWithUsage(getDb());

  return (
    <>
      <PageHeader
        title="Tags"
        description="Optional labels that cut across categories, like “goa trip” or “reimbursable”. You can also create them while adding a transaction."
      />
      <Card>
        <CardContent className="grid gap-4">
          <AddNameForm action={createTagAction} label="Add" placeholder="New tag" maxLength={TAG_NAME_MAX} />
          {tags.length === 0 ? (
            <p className="text-sm text-muted-foreground">No tags yet.</p>
          ) : (
            <ul className="divide-y divide-border">
              {tags.map((t) => (
                <li key={t.id} className="flex items-center gap-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">#{t.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {t.transactionCount
                        ? `${t.transactionCount} transaction${t.transactionCount === 1 ? "" : "s"}`
                        : "Unused"}
                    </p>
                  </div>
                  <RenameDialog
                    action={renameTagAction}
                    id={t.id}
                    name={t.name}
                    title="Rename tag"
                    maxLength={TAG_NAME_MAX}
                  />
                  <form action={deleteTagAction}>
                    <input type="hidden" name="id" value={t.id} />
                    <ConfirmButton
                      confirmLabel={t.transactionCount ? "Untag & delete" : "Click again to delete"}
                    >
                      Delete
                    </ConfirmButton>
                  </form>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </>
  );
}
