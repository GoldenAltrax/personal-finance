import type { Metadata } from "next";
import { ArchiveRestore, Archive, ChevronDown, ChevronUp, Pencil, Plus } from "lucide-react";
import { CategoryIcon } from "@/components/category-icon";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getDb } from "@/db";
import type { TxnKind } from "@/db/schema";
import { requireSession } from "@/lib/auth/dal";
import { listCategoriesWithUsage, type CategoryWithUsage } from "@/lib/reference/categories";
import {
  addDefaultCategoriesAction,
  archiveCategoryAction,
  deleteCategoryAction,
  moveCategoryAction,
} from "./actions";
import { CategoryDialog } from "./category-dialog";
import { ConfirmButton } from "@/components/forms";

export const metadata: Metadata = { title: "Categories · Finance" };

function usageLabel(c: CategoryWithUsage) {
  const parts = [];
  if (c.transactionCount)
    parts.push(`${c.transactionCount} transaction${c.transactionCount === 1 ? "" : "s"}`);
  if (c.ruleCount) parts.push(`${c.ruleCount} recurring`);
  return parts.join(" · ") || "Unused";
}

function MoveButton({
  id,
  direction,
  disabled,
}: {
  id: number;
  direction: "up" | "down";
  disabled: boolean;
}) {
  const Icon = direction === "up" ? ChevronUp : ChevronDown;
  return (
    <form action={moveCategoryAction}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="direction" value={direction} />
      <Button
        type="submit"
        variant="ghost"
        size="icon-sm"
        disabled={disabled}
        aria-label={`Move ${direction}`}
      >
        <Icon />
      </Button>
    </form>
  );
}

function CategoryRow({ c, index, total }: { c: CategoryWithUsage; index: number; total: number }) {
  return (
    <li className="flex items-center gap-3 py-2">
      <CategoryIcon icon={c.icon} color={c.color} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{c.name}</p>
        <p className="text-xs text-muted-foreground">{usageLabel(c)}</p>
      </div>
      <div className="flex items-center">
        <MoveButton id={c.id} direction="up" disabled={index === 0} />
        <MoveButton id={c.id} direction="down" disabled={index === total - 1} />
        <CategoryDialog
          category={c}
          trigger={
            <Button variant="ghost" size="icon-sm" aria-label={`Edit ${c.name}`}>
              <Pencil />
            </Button>
          }
        />
        <form action={archiveCategoryAction}>
          <input type="hidden" name="id" value={c.id} />
          <input type="hidden" name="archived" value="true" />
          <Button
            type="submit"
            variant="ghost"
            size="icon-sm"
            aria-label={`Archive ${c.name}`}
            title="Archive"
          >
            <Archive />
          </Button>
        </form>
      </div>
    </li>
  );
}

function KindCard({ kind, items }: { kind: TxnKind; items: CategoryWithUsage[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{kind === "expense" ? "Expenses" : "Income"}</CardTitle>
        <CardDescription>
          {items.length} active categor{items.length === 1 ? "y" : "ies"}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {items.length ? (
          <ul className="divide-y divide-border">
            {items.map((c, i) => (
              <CategoryRow key={c.id} c={c} index={i} total={items.length} />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No {kind} categories yet.</p>
        )}
        <CategoryDialog
          defaultKind={kind}
          trigger={
            <Button variant="outline" size="sm" className="mt-3">
              <Plus /> Add {kind} category
            </Button>
          }
        />
      </CardContent>
    </Card>
  );
}

export default async function CategoriesPage() {
  await requireSession();
  const all = listCategoriesWithUsage(getDb());
  const active = all.filter((c) => !c.archived);
  const archived = all.filter((c) => c.archived);

  return (
    <>
      <PageHeader
        title="Categories"
        description="Used for budgets and transactions. Categories in use can be archived but not deleted."
      />

      {all.length === 0 ? (
        <Card className="mb-4">
          <CardHeader>
            <CardTitle>Start with suggestions?</CardTitle>
            <CardDescription>
              Adds 16 expense and 6 income categories (groceries, rent, salary…). You can rename or remove any
              of them.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form action={addDefaultCategoriesAction}>
              <Button type="submit">Add suggested categories</Button>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-4">
        <KindCard kind="expense" items={active.filter((c) => c.kind === "expense")} />
        <KindCard kind="income" items={active.filter((c) => c.kind === "income")} />

        {archived.length ? (
          <Card>
            <CardHeader>
              <CardTitle>Archived</CardTitle>
              <CardDescription>
                Hidden when adding transactions and budgets. Past data keeps them.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="divide-y divide-border">
                {archived.map((c) => (
                  <li key={c.id} className="flex items-center gap-3 py-2">
                    <CategoryIcon icon={c.icon} color={c.color} className="opacity-60" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{c.name}</p>
                      <p className="text-xs text-muted-foreground">
                        <span className="capitalize">{c.kind}</span> · {usageLabel(c)}
                      </p>
                    </div>
                    <form action={archiveCategoryAction} className="flex items-center gap-1">
                      <input type="hidden" name="id" value={c.id} />
                      <input type="hidden" name="archived" value="false" />
                      <Button type="submit" variant="ghost" size="sm">
                        <ArchiveRestore /> Restore
                      </Button>
                      {c.transactionCount + c.ruleCount === 0 ? (
                        <ConfirmButton formAction={deleteCategoryAction}>Delete</ConfirmButton>
                      ) : null}
                    </form>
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
