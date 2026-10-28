"use client";

import { useState, useTransition, type ReactElement } from "react";
import { AppearancePicker } from "@/components/appearance-picker";
import { CategoryIcon } from "@/components/category-icon";
import { ConfirmButton, FormError, useFormSubmit } from "@/components/forms";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { COLOR_PALETTE } from "@/lib/reference/appearance";
import type { CategoryWithUsage } from "@/lib/reference/categories";
import type { TxnKind } from "@/db/schema";
import { deleteCategoryAction, saveCategoryAction } from "./actions";

export function CategoryDialog({
  category,
  defaultKind = "expense",
  trigger,
}: {
  /** Omit to create a new category. */
  category?: CategoryWithUsage;
  defaultKind?: TxnKind;
  trigger: ReactElement;
}) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<TxnKind>(category?.kind ?? defaultKind);
  const [name, setName] = useState(category?.name ?? "");
  const [color, setColor] = useState(category?.color ?? COLOR_PALETTE[0]);
  const [icon, setIcon] = useState(category?.icon ?? "circle");
  const [, startDelete] = useTransition();
  const { state, onSubmit, pending } = useFormSubmit(async (prev, formData) => {
    const next = await saveCategoryAction(prev, formData);
    if (next.ok) {
      setOpen(false);
      if (!category) setName("");
    }
    return next;
  });

  const inUse = category ? category.transactionCount + category.ruleCount : 0;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={trigger} />
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        <form onSubmit={onSubmit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{category ? "Edit category" : "New category"}</DialogTitle>
          </DialogHeader>
          {category ? <input type="hidden" name="id" value={category.id} /> : null}

          <div className="flex items-center gap-3 rounded-lg bg-muted/50 p-3">
            <CategoryIcon icon={icon} color={color} />
            <span className="truncate font-medium">{name || "Preview"}</span>
          </div>

          <div className="grid gap-2">
            <Label htmlFor={`cat-name-${category?.id ?? "new"}`}>Name</Label>
            <Input
              id={`cat-name-${category?.id ?? "new"}`}
              name="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={40}
              required
              autoComplete="off"
            />
          </div>

          {category ? null : (
            <fieldset className="grid gap-2">
              <legend className="mb-2 text-sm font-medium">Type</legend>
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
                {(["expense", "income"] as const).map((k) => (
                  <label
                    key={k}
                    className="cursor-pointer rounded-md py-1 text-center text-sm capitalize text-muted-foreground has-checked:bg-background has-checked:text-foreground has-checked:shadow-sm has-focus-visible:ring-2 has-focus-visible:ring-ring"
                  >
                    <input
                      type="radio"
                      name="kind"
                      value={k}
                      checked={kind === k}
                      onChange={() => setKind(k)}
                      className="sr-only"
                    />
                    {k}
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          <AppearancePicker color={color} icon={icon} onColor={setColor} onIcon={setIcon} />

          <FormError state={state} />

          <DialogFooter className="sm:justify-between">
            {category ? (
              inUse > 0 ? (
                <p className="self-center text-xs text-muted-foreground">
                  In use, so it can be archived but not deleted.
                </p>
              ) : (
                <ConfirmButton
                  onConfirm={() =>
                    startDelete(async () => {
                      const formData = new FormData();
                      formData.set("id", String(category.id));
                      await deleteCategoryAction(formData);
                      setOpen(false);
                    })
                  }
                >
                  Delete
                </ConfirmButton>
              )
            ) : (
              <span />
            )}
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <DialogClose render={<Button type="button" variant="outline" />}>Cancel</DialogClose>
              <Button type="submit" disabled={pending}>
                {category ? "Save" : "Add category"}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
