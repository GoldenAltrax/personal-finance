"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";

const FLASH_COOKIE = "finance_flash";

/** Shows a server action's error once (see lib/flash.ts), then clears the cookie. */
export function FlashMessage({ message }: { message: string }) {
  const [open, setOpen] = useState(true);

  useEffect(() => {
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${FLASH_COOKIE}=; Max-Age=0; Path=/; SameSite=Strict${secure}`;
  }, []);

  if (!open) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-[60] flex justify-center px-4 md:bottom-6">
      <div
        role="alert"
        className="pointer-events-auto flex max-w-md items-start gap-3 rounded-lg border border-destructive/40 bg-card px-4 py-3 text-sm shadow-lg"
      >
        <p className="flex-1 text-destructive">{message}</p>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Dismiss"
          className="-my-1 -mr-2"
          onClick={() => setOpen(false)}
        >
          <X className="size-4" />
        </Button>
      </div>
    </div>
  );
}
