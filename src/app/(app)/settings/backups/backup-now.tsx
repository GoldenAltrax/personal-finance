"use client";

import { useActionState } from "react";
import { DatabaseBackup } from "lucide-react";
import { FormError } from "@/components/forms";
import { Button } from "@/components/ui/button";
import { backupNowAction } from "./actions";

export function BackupNowButton() {
  const [state, formAction, pending] = useActionState(backupNowAction, {});
  return (
    <form action={formAction} className="grid gap-2">
      <Button type="submit" disabled={pending} className="w-fit">
        <DatabaseBackup /> {pending ? "Backing up…" : "Back up now"}
      </Button>
      {state.message ? (
        <p role="status" className="text-sm text-muted-foreground">
          {state.message}
        </p>
      ) : null}
      <FormError state={state} />
    </form>
  );
}
