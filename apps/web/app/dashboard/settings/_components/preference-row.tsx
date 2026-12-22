import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function PreferenceRow({
  title,
  description,
  control,
  children,
  className,
}: {
  title: string;
  description?: string;
  control: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("space-y-3 py-4", className)}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-medium text-foreground">{title}</p>
          {description ? (
            <p className="text-xs leading-relaxed text-muted-foreground">
              {description}
            </p>
          ) : null}
        </div>
        <div className="shrink-0 pt-0.5">{control}</div>
      </div>
      {children}
    </div>
  );
}

export function PreferenceSection({
  title,
  description,
  children,
  footer,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <section className="space-y-1">
      <div className="space-y-1">
        <h2 className="text-base font-semibold text-foreground">{title}</h2>
        {description ? (
          <p className="text-sm text-muted-foreground">{description}</p>
        ) : null}
      </div>
      <div className="divide-y divide-border border-y border-border">
        {children}
      </div>
      {footer ? <div className="pt-3">{footer}</div> : null}
    </section>
  );
}

export function PreferenceSaveStatus({
  saving,
  ok,
  error,
}: {
  saving: boolean;
  ok: boolean;
  error: string | null;
}) {
  if (error) {
    return <p className="text-sm text-destructive">{error}</p>;
  }
  if (saving) {
    return <p className="text-xs text-muted-foreground">Salvando…</p>;
  }
  if (ok) {
    return (
      <p className="text-xs text-green-600 dark:text-green-400">Salvo</p>
    );
  }
  return null;
}
