"use client";

import { Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { dashboardFilterSearchInputClassName } from "@/lib/dashboard-filter-controls";

export const FILTER_SEARCH_PLACEHOLDERS = {
  itemCatalog: "Buscar por título, SKU ou MLB...",
  orderCatalog: "Buscar por pedido, título, SKU ou MLB...",
  campaign: "Buscar campanha...",
} as const;

interface DashboardFilterSearchInputProps {
  value: string;
  onChange: (value: string) => void;
  onClear?: () => void;
  placeholder: string;
  ariaLabel?: string;
  className?: string;
  inputClassName?: string;
  disabled?: boolean;
  maxLength?: number;
}

export function DashboardFilterSearchInput({
  value,
  onChange,
  onClear,
  placeholder,
  ariaLabel,
  className = "relative flex-1",
  inputClassName,
  disabled = false,
  maxLength,
}: DashboardFilterSearchInputProps) {
  const handleClear = onClear ?? (() => onChange(""));

  return (
    <div className={className}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
      <input
        type="text"
        aria-label={ariaLabel ?? placeholder}
        placeholder={placeholder}
        value={value}
        maxLength={maxLength}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className={cn(dashboardFilterSearchInputClassName, inputClassName)}
      />
      {value ? (
        <button
          type="button"
          aria-label="Limpar busca"
          onClick={handleClear}
          className="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer text-muted-foreground transition-colors hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </div>
  );
}
