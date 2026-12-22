import type { LucideIcon } from "lucide-react";
import { AlertTriangle, CircleAlert, Info } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type AttentionTone = "info" | "warning" | "danger";

const TONE_STYLES: Record<AttentionTone, string> = {
  info: "border-primary/25 bg-primary/8 text-foreground",
  warning: "border-warning/30 bg-warning/8 text-foreground",
  danger: "border-destructive/30 bg-destructive/8 text-foreground",
};

const TONE_ICONS: Record<AttentionTone, LucideIcon> = {
  info: Info,
  warning: AlertTriangle,
  danger: CircleAlert,
};

interface IAttentionStripProps {
  title: string;
  description?: string;
  tone?: AttentionTone;
  action?: ReactNode;
  className?: string;
}

export function AttentionStrip({
  title,
  description,
  tone = "info",
  action,
  className,
}: IAttentionStripProps) {
  const Icon = TONE_ICONS[tone];

  return (
    <section
      aria-label="Atenção"
      className={cn(
        "flex flex-col gap-3 rounded-xl border px-4 py-3 sm:flex-row sm:items-center",
        TONE_STYLES[tone],
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <Icon
          className={cn(
            "mt-0.5 h-4 w-4 shrink-0",
            tone === "danger" && "text-destructive",
            tone === "warning" && "text-warning",
            tone === "info" && "text-primary",
          )}
          aria-hidden="true"
        />
        <div className="min-w-0">
          <p className="text-sm font-medium">{title}</p>
          {description ? (
            <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
              {description}
            </p>
          ) : null}
        </div>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </section>
  );
}
