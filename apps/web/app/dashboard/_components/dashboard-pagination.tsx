"use client";

import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { buildPageRange, clampPage, normalizeTotalPages } from "@/lib/pagination";
import { cn } from "@/lib/utils";

interface DashboardPaginationProps {
  page: number;
  totalPages: number;
  pageStart: number;
  pageEnd: number;
  total: number;
  itemLabel: string;
  onPage: (page: number) => void;
  className?: string;
  compact?: boolean;
}

export function DashboardPagination({
  page,
  totalPages,
  pageStart,
  pageEnd,
  total,
  itemLabel,
  onPage,
  className,
  compact,
}: DashboardPaginationProps) {
  const safeTotalPages = normalizeTotalPages(totalPages);
  const currentPage = clampPage(page, safeTotalPages);

  if (safeTotalPages <= 1) return null;

  return (
    <div
      className={cn(
        "flex flex-col gap-3 px-1 sm:flex-row sm:items-center sm:justify-between",
        compact && "flex-row items-center justify-end px-0",
        className,
      )}
    >
      <p className={cn("text-xs text-muted-foreground", compact && "hidden")}>
        Exibindo {pageStart}
        {"\u2013"}
        {pageEnd} de {total.toLocaleString("pt-BR")} {itemLabel}
      </p>

      <div className="flex items-center gap-1">
        <PageButton
          onClick={() => onPage(Math.max(1, currentPage - 1))}
          disabled={currentPage === 1}
          label="Anterior"
          compact={compact}
        >
          <ChevronLeft className="h-4 w-4" />
        </PageButton>

        {buildPageRange(currentPage, safeTotalPages).map((entry, index) =>
          entry === "..." ? (
            <span
              key={`ellipsis-${index}`}
              className={cn(
                "text-center text-xs text-muted-foreground",
                compact ? "w-7" : "w-8",
              )}
            >
              &hellip;
            </span>
          ) : (
            <PageButton
              key={entry}
              onClick={() => onPage(entry)}
              active={entry === currentPage}
              compact={compact}
            >
              {entry}
            </PageButton>
          ),
        )}

        <PageButton
          onClick={() => onPage(Math.min(safeTotalPages, currentPage + 1))}
          disabled={currentPage === safeTotalPages}
          label="Próxima"
          compact={compact}
        >
          <ChevronRight className="h-4 w-4" />
        </PageButton>
      </div>
    </div>
  );
}

function PageButton({
  children,
  onClick,
  disabled,
  active,
  label,
  compact,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  label?: string;
  compact?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className={cn(
        "flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-xs font-medium transition-colors",
        compact && "h-7 w-7",
        active
          ? "bg-primary text-primary-foreground"
          : "text-muted-foreground hover:bg-muted hover:text-foreground",
        disabled && "pointer-events-none opacity-40",
      )}
    >
      {children}
    </button>
  );
}
