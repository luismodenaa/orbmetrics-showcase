"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";

export interface IDecisionSummaryItem {
  label: string;
  value: string;
  detail: string;
  href?: string;
  tone?: "default" | "positive" | "attention" | "danger";
}

const TONE_CLASS = {
  default: "bg-primary",
  positive: "bg-success",
  attention: "bg-warning",
  danger: "bg-destructive",
} as const;

export function DecisionSummary({
  title,
  description,
  items,
}: {
  title: string;
  description?: string;
  items: IDecisionSummaryItem[];
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  function resolveHref(href: string): string {
    if (!href.startsWith("?")) return href;
    const next = new URLSearchParams(searchParams.toString());
    const changes = new URLSearchParams(href.slice(1));
    changes.forEach((value, key) => next.set(key, value));
    return `${pathname}?${next.toString()}`;
  }

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="border-b border-border px-4 py-4 sm:px-5">
        <h2 className="text-base font-semibold text-foreground">{title}</h2>
        {description ? (
          <p className="mt-1 text-sm leading-5 text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      <div className="grid sm:grid-cols-2 xl:grid-cols-4">
        {items.map((item, index) => {
          const content = (
            <>
              <span
                className={cn(
                  "absolute inset-y-4 left-0 w-0.5 rounded-full",
                  TONE_CLASS[item.tone ?? "default"],
                )}
                aria-hidden="true"
              />
              <p className="text-sm font-medium text-muted-foreground">{item.label}</p>
              <p className="mt-2 text-2xl font-semibold tracking-tight tabular-nums text-foreground">
                {item.value}
              </p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">{item.detail}</p>
            </>
          );
          const className = cn(
            "relative min-h-32 border-border px-4 py-4 transition-colors sm:px-5",
            index > 0 && "border-t sm:border-t-0 sm:border-l",
            index === 2 && "sm:border-l-0 sm:border-t xl:border-l xl:border-t-0",
            index === 3 && "sm:border-t xl:border-t-0",
            item.href &&
              "block hover:bg-surface-interactive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          );

          return item.href ? (
            <Link key={item.label} href={resolveHref(item.href)} className={className}>
              {content}
            </Link>
          ) : (
            <div key={item.label} className={className}>
              {content}
            </div>
          );
        })}
      </div>
    </section>
  );
}
