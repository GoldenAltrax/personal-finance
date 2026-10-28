import Link from "next/link";
import {
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Lightbulb,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import type { Insight, Tone } from "@/lib/insights/rules";
import { cn } from "@/lib/utils";

const TONES: Record<Tone, { icon: LucideIcon; className: string; label: string }> = {
  alert: { icon: CircleAlert, className: "text-red-500", label: "Needs attention" },
  warn: { icon: TriangleAlert, className: "text-amber-500", label: "Worth a look" },
  good: { icon: CircleCheck, className: "text-emerald-500", label: "Good news" },
  info: { icon: Lightbulb, className: "text-sky-500", label: "Good to know" },
};

/** Insights as a list: an icon and label for the tone (never colour alone), the finding and why. */
export function InsightList({ insights }: { insights: Insight[] }) {
  return (
    <ul className="divide-y divide-border">
      {insights.map((i) => {
        const tone = TONES[i.tone];
        const Icon = tone.icon;
        const body = (
          <>
            <Icon className={cn("mt-0.5 size-5 shrink-0", tone.className)} aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">
                <span className="sr-only">{tone.label}: </span>
                {i.title}
              </p>
              {i.detail ? <p className="text-xs text-muted-foreground">{i.detail}</p> : null}
            </div>
            {i.href ? (
              <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
            ) : null}
          </>
        );
        return (
          <li key={i.id}>
            {i.href ? (
              <Link href={i.href} className="-mx-2 flex gap-3 rounded-lg px-2 py-2.5 hover:bg-muted/50">
                {body}
              </Link>
            ) : (
              <div className="flex gap-3 py-2.5">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
