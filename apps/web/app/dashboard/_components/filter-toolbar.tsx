import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface IFilterToolbarProps {
  children: ReactNode;
  className?: string;
  ariaLabel?: string;
}

export function FilterToolbar({
  children,
  className,
  ariaLabel = "Filtros da listagem",
}: IFilterToolbarProps) {
  return (
    <section
      aria-label={ariaLabel}
      className={cn(
        "rounded-xl border border-border bg-card p-3 sm:p-4",
        className,
      )}
    >
      {children}
    </section>
  );
}
