"use client";

/** Colour swatches (plus a custom colour) and an icon grid, posting `color` and `icon` form fields. */
import { ICONS } from "@/components/category-icon";
import { COLOR_PALETTE, ICON_NAMES, type IconName } from "@/lib/reference/appearance";
import { cn } from "@/lib/utils";

export function AppearancePicker({
  color,
  icon,
  onColor,
  onIcon,
}: {
  color: string;
  icon: string;
  onColor: (color: string) => void;
  onIcon: (icon: IconName) => void;
}) {
  return (
    <>
      <fieldset className="grid gap-2">
        <legend className="mb-2 text-sm font-medium">Colour</legend>
        <div className="flex flex-wrap items-center gap-1.5">
          {COLOR_PALETTE.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={c}
              aria-pressed={color === c}
              onClick={() => onColor(c)}
              className="size-7 rounded-full ring-offset-2 ring-offset-popover outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:ring-2 aria-pressed:ring-foreground"
              style={{ backgroundColor: c }}
            />
          ))}
          <label className="relative ml-1 flex items-center gap-1.5 text-xs text-muted-foreground">
            <input
              type="color"
              name="color"
              value={color}
              onChange={(e) => onColor(e.target.value)}
              className="size-7 cursor-pointer rounded-full border border-border bg-transparent p-0"
              aria-label="Custom colour"
            />
            Custom
          </label>
        </div>
      </fieldset>

      <fieldset className="grid gap-2">
        <legend className="mb-2 text-sm font-medium">Icon</legend>
        <div className="grid grid-cols-8 gap-1">
          {ICON_NAMES.map((name) => {
            const Icon = ICONS[name];
            return (
              <label
                key={name}
                title={name}
                className={cn(
                  "flex aspect-square cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring",
                  icon === name && "bg-muted text-foreground ring-1 ring-foreground/30",
                )}
              >
                <input
                  type="radio"
                  name="icon"
                  value={name}
                  checked={icon === name}
                  onChange={() => onIcon(name)}
                  className="sr-only"
                  aria-label={name}
                />
                <Icon className="size-4" aria-hidden style={icon === name ? { color } : undefined} />
              </label>
            );
          })}
        </div>
      </fieldset>
    </>
  );
}
