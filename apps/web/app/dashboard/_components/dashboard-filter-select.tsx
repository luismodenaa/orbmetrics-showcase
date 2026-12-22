"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { Tooltip } from "@/components/ui/tooltip";
import {
  dashboardFilterDropdownPanelClassName,
  dashboardFilterSelectClassName,
} from "@/lib/dashboard-filter-controls";

export interface DashboardFilterSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
  disabledReason?: string;
}

interface DashboardFilterSelectProps {
  value: string;
  options: DashboardFilterSelectOption[];
  onChange: (value: string) => void;
  /** Classes no wrapper (ex.: `min-w-[148px] shrink-0`). */
  className?: string;
  triggerClassName?: string;
  /** Largura máxima do menu (rótulos longos). */
  menuMaxWidthClassName?: string;
  /**
   * `auto`: ancora à esquerda do trigger; se o menu ultrapassar a borda direita da tela, ancora à direita.
   * `left` / `right`: força o alinhamento (ignora detecção).
   */
  menuAlign?: "left" | "right" | "auto";
  "aria-label"?: string;
  disabled?: boolean;
  disabledReason?: string;
}

export function DashboardFilterSelect({
  value,
  options,
  onChange,
  className,
  triggerClassName,
  menuMaxWidthClassName = "max-w-sm",
  menuAlign = "auto",
  "aria-label": ariaLabel,
  disabled,
  disabledReason,
}: DashboardFilterSelectProps) {
  const [open, setOpen] = useState(false);
  const [autoAlignEnd, setAutoAlignEnd] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const selected = options.find((o) => o.value === value) ?? options[0];
  const label = selected?.label ?? "";

  function maxMenuWidthPx(): number {
    const c = menuMaxWidthClassName;
    if (c.includes("max-w-md")) return 448;
    if (c.includes("max-w-lg")) return 512;
    if (c.includes("max-w-xl")) return 576;
    if (c.includes("max-w-xs")) return 320;
    return 384;
  }

  useLayoutEffect(() => {
    if (!open || menuAlign !== "auto") {
      if (!open) setAutoAlignEnd(false);
      return;
    }

    const gutter = 12;
    const minMenu = 200;

    function measure() {
      const el = ref.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const estWidth = Math.min(maxMenuWidthPx(), Math.max(r.width, minMenu));
      setAutoAlignEnd(r.left + estWidth > window.innerWidth - gutter);
    }

    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [open, menuAlign, menuMaxWidthClassName]);

  const alignMenuEnd =
    menuAlign === "right" || (menuAlign === "auto" && autoAlignEnd);

  useEffect(() => {
    function onDocMouseDown(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onDocMouseDown);
    return () => document.removeEventListener("mousedown", onDocMouseDown);
  }, []);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const trigger = (
    <button
      type="button"
      disabled={disabled}
      aria-expanded={open}
      aria-haspopup="listbox"
      aria-label={ariaLabel}
      onClick={() => !disabled && setOpen((o) => !o)}
      className={cn(
        dashboardFilterSelectClassName,
        "inline-flex w-full max-w-full items-center justify-between gap-2 text-foreground",
        disabled && "opacity-50",
        triggerClassName,
      )}
    >
      <span className="min-w-0 flex-1 truncate text-left">{label}</span>
      <ChevronDown
        className={cn("h-3 w-3 shrink-0 opacity-70 transition-transform", open && "rotate-180")}
      />
    </button>
  );

  return (
    <div ref={ref} className={cn("relative inline-block max-w-full", className)}>
      {disabled && disabledReason ? (
        <Tooltip content={disabledReason} side="bottom">
          <span className="inline-flex w-full">{trigger}</span>
        </Tooltip>
      ) : (
        trigger
      )}

      {open && !disabled && (
        <ul
          role="listbox"
          className={cn(
            "absolute top-full z-50 mt-2 max-h-64 min-w-full overflow-y-auto",
            dashboardFilterDropdownPanelClassName,
            menuMaxWidthClassName,
            alignMenuEnd ? "right-0 left-auto" : "left-0 right-auto",
          )}
        >
          {options.map((opt, optIndex) => {
            const option = (
              <button
                type="button"
                role="option"
                aria-selected={value === opt.value}
                aria-disabled={opt.disabled || undefined}
                onClick={() => {
                  if (opt.disabled) return;
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={cn(
                  "w-full px-3 py-2 text-left text-xs font-medium transition-colors",
                  opt.disabled
                    ? "cursor-not-allowed opacity-45"
                    : "cursor-pointer hover:bg-muted",
                  value === opt.value
                    ? "font-semibold text-primary"
                    : "text-muted-foreground",
                )}
              >
                <span className="block truncate">{opt.label}</span>
              </button>
            );

            return (
              <li key={`${optIndex}-${opt.value}-${opt.label}`} role="presentation">
                {opt.disabled && opt.disabledReason ? (
                  <Tooltip content={opt.disabledReason} side="right">
                    <span className="block">{option}</span>
                  </Tooltip>
                ) : (
                  option
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
