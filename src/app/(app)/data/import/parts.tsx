"use client";

/** Small pieces shared by the import wizard's steps. */
import type { ReactNode } from "react";
import { Label } from "@/components/ui/label";
import type { RowStatus } from "@/lib/import/import";

export const STATUS: Record<RowStatus, { label: string; className: string }> = {
  ready: { label: "Ready", className: "border-emerald-500/50 text-emerald-500" },
  "possible-duplicate": { label: "Possible duplicate", className: "border-amber-500/50 text-amber-500" },
  duplicate: { label: "Already imported", className: "text-muted-foreground" },
  error: { label: "Problem", className: "border-red-500/50 text-red-500" },
};

export function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
    </div>
  );
}
