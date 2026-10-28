"use client";

/** Small form building blocks shared by the settings pages. */
import { startTransition, useActionState, useState, type FormEvent, type ReactNode } from "react";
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
import type { ActionState, FormAction } from "@/lib/action-state";

/**
 * useActionState for forms that submit through onSubmit instead of <form action>.
 * React resets a form after every form action (failures included), which snaps
 * <select>s and radios back to their defaults while component state keeps the
 * user's choice, so the next submit could send something other than what's on
 * screen. Submitting this way keeps the two in sync.
 */
export function useFormSubmit(action: FormAction) {
  const [state, dispatch, pending] = useActionState<ActionState, FormData>(action, {});
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
    startTransition(() => dispatch(formData));
  };
  return { state, onSubmit, pending };
}

export function FormError({ state }: { state: ActionState }) {
  return state.error ? (
    <p role="alert" className="text-sm text-destructive">
      {state.error}
    </p>
  ) : null;
}

/** One-line "add" form: a name input and a button. Clears itself on success. */
export function AddNameForm({
  action,
  label,
  placeholder,
  maxLength,
}: {
  action: FormAction;
  label: string;
  placeholder?: string;
  maxLength: number;
}) {
  // Controlled, because React resets uncontrolled fields after every action, which would wipe the text on an error.
  const [value, setValue] = useState("");
  const [state, formAction, pending] = useActionState<ActionState, FormData>(async (prev, formData) => {
    const next = await action(prev, formData);
    if (next.ok) setValue("");
    return next;
  }, {});
  return (
    <form action={formAction} className="grid gap-2">
      <div className="flex gap-2">
        <Input
          name="name"
          aria-label={label}
          placeholder={placeholder}
          maxLength={maxLength}
          required
          autoComplete="off"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <Button type="submit" disabled={pending}>
          {label}
        </Button>
      </div>
      <FormError state={state} />
    </form>
  );
}

/** A "Rename" button that opens a dialog with a single name field. */
export function RenameDialog({
  action,
  id,
  name,
  title,
  maxLength,
}: {
  action: FormAction;
  id: number;
  name: string;
  title: string;
  maxLength: number;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(name);
  const [state, formAction, pending] = useActionState<ActionState, FormData>(async (prev, formData) => {
    const next = await action(prev, formData);
    if (next.ok) setOpen(false);
    return next;
  }, {});

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setValue(name);
        setOpen(next);
      }}
    >
      <DialogTrigger render={<Button variant="ghost" size="sm" />}>Rename</DialogTrigger>
      <DialogContent>
        <form action={formAction} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
          <input type="hidden" name="id" value={id} />
          <div className="grid gap-2">
            <Label htmlFor={`rename-${id}`}>Name</Label>
            <Input
              id={`rename-${id}`}
              name="name"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              maxLength={maxLength}
              required
              autoComplete="off"
            />
          </div>
          <FormError state={state} />
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" />}>Cancel</DialogClose>
            <Button type="submit" disabled={pending}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * A submit button that asks for a second click before submitting, instead of
 * a browser confirm(). Pass `formAction` to submit a different action than the form's,
 * or `onConfirm` to run a callback instead of submitting.
 */
export function ConfirmButton({
  children,
  confirmLabel = "Click again to confirm",
  formAction,
  onConfirm,
  size = "sm",
}: {
  children: ReactNode;
  confirmLabel?: string;
  formAction?: (formData: FormData) => void | Promise<void>;
  onConfirm?: () => void;
  size?: "sm" | "default";
}) {
  const [armed, setArmed] = useState(false);
  return armed ? (
    <Button
      type={onConfirm ? "button" : "submit"}
      size={size}
      variant="destructive"
      formAction={onConfirm ? undefined : formAction}
      onClick={onConfirm}
      autoFocus
      onBlur={() => setArmed(false)}
    >
      {confirmLabel}
    </Button>
  ) : (
    <Button type="button" size={size} variant="ghost" onClick={() => setArmed(true)}>
      {children}
    </Button>
  );
}
