"use client";

import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TransactionDialog } from "./transaction-dialog";
import type { EntryDefaults, TxnOptions } from "./types";

/** True when a keypress belongs to a text field or an open dialog, not the page. */
export function isTypingTarget(e: KeyboardEvent) {
  const el = e.target as HTMLElement | null;
  return (
    e.metaKey ||
    e.ctrlKey ||
    e.altKey ||
    !!el?.closest("input, textarea, select, [contenteditable=true]") ||
    !!document.querySelector("[role=dialog]")
  );
}

/** "Add" button; N opens it from anywhere on the page. Stays open after each save for quick entry. */
export function AddTransaction({
  options,
  initialDefaults,
}: {
  options: TxnOptions;
  initialDefaults: EntryDefaults;
}) {
  const [open, setOpen] = useState(false);
  const [defaults, setDefaults] = useState(initialDefaults);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === "n" || e.key === "N") && !isTypingTarget(e)) {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <Button onClick={() => setOpen(true)} aria-keyshortcuts="n">
        <Plus /> Add
        <kbd className="ml-1 hidden rounded border border-primary-foreground/30 px-1 text-[0.65rem] leading-4 font-normal opacity-80 md:inline">
          N
        </kbd>
      </Button>
      <TransactionDialog
        open={open}
        onOpenChange={setOpen}
        options={options}
        defaults={defaults}
        onSaved={setDefaults}
      />
    </>
  );
}
