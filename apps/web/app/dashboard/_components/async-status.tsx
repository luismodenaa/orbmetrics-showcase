import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

export function InlineUpdateStatus({
  visible,
  label = "Atualizando análise…",
  className,
}: {
  visible: boolean;
  label?: string;
  className?: string;
}) {
  if (!visible) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex min-h-9 items-center gap-2 rounded-lg border border-primary/20 bg-primary/8 px-3 py-2 text-xs font-medium text-foreground",
        className,
      )}
    >
      <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" aria-hidden="true" />
      {label}
    </div>
  );
}
