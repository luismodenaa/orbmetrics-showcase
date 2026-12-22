import { CalendarClock, CircleAlert } from "lucide-react";
import { cn } from "@/lib/utils";

interface IDataFreshnessProps {
  label: string;
  detail?: string;
  state?: "current" | "stale";
  className?: string;
}

export function DataFreshness({
  label,
  detail,
  state = "current",
  className,
}: IDataFreshnessProps) {
  const Icon = state === "stale" ? CircleAlert : CalendarClock;

  return (
    <div
      role={state === "stale" ? "alert" : "status"}
      className={cn(
        "flex min-w-0 items-start gap-2 text-xs leading-5 text-muted-foreground",
        state === "stale" && "text-warning",
        className,
      )}
    >
      <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <p>
        <span className="font-medium text-foreground">{label}</span>
        {detail ? <span> {detail}</span> : null}
      </p>
    </div>
  );
}
