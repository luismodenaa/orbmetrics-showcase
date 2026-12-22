import type { LucideIcon } from "lucide-react";

export function InsightMetric({
  icon: Icon,
  value,
  label,
  tone,
}: {
  icon: LucideIcon;
  value: string;
  label: string;
  tone: string;
}) {
  return (
    <div className="flex h-full flex-col rounded-lg border border-border/60 bg-muted/20 px-3 py-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xl font-bold tabular-nums leading-none text-foreground">
          {value}
        </p>
        <span
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md ${tone}`}
        >
          <Icon className="h-4 w-4" />
        </span>
      </div>
      <p className="mt-1.5 min-h-10 text-xs leading-snug text-muted-foreground">
        {label}
      </p>
    </div>
  );
}
