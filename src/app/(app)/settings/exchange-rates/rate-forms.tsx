"use client";

import { useActionState, useState } from "react";
import { RefreshCw } from "lucide-react";
import { FormError, useFormSubmit } from "@/components/forms";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fetchTodayRateAction, saveManualRateAction } from "./actions";

export function ManualRateForm({ today }: { today: string }) {
  // Controlled so a rejected value stays in the field.
  const [date, setDate] = useState(today);
  const [rate, setRate] = useState("");
  const { state, onSubmit, pending } = useFormSubmit(async (prev, formData) => {
    const next = await saveManualRateAction(prev, formData);
    if (next.ok) setRate("");
    return next;
  });

  return (
    <form onSubmit={onSubmit} className="grid gap-2">
      <div className="flex flex-wrap items-end gap-2">
        <div className="grid gap-1.5">
          <Label htmlFor="rate-date">Date</Label>
          <Input
            id="rate-date"
            type="date"
            name="date"
            required
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="w-40"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="rate-value">₹ per $1</Label>
          <Input
            id="rate-value"
            name="rate"
            inputMode="decimal"
            placeholder="95.18"
            required
            autoComplete="off"
            value={rate}
            onChange={(e) => setRate(e.target.value)}
            className="w-28"
          />
        </div>
        <Button type="submit" disabled={pending}>
          Save rate
        </Button>
      </div>
      <FormError state={state} />
    </form>
  );
}

export function FetchNowButton() {
  const [state, formAction, pending] = useActionState(fetchTodayRateAction, {});
  return (
    <form action={formAction} className="grid gap-2">
      <Button type="submit" variant="outline" size="sm" disabled={pending} className="w-fit">
        <RefreshCw className={pending ? "animate-spin" : undefined} /> Get today&apos;s rate
      </Button>
      <FormError state={state} />
    </form>
  );
}
