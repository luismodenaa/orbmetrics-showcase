import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { endOfMonth, format } from "date-fns";
import { toZonedTime } from "date-fns-tz";
import type {
  FinancialDreGroup,
  FinancialEntryOrigin,
  FinancialEntryStatus,
  FinancialEntryType,
} from "@/lib/types/financial";
import { dashboardFilterNativeDateOrMonthInputClassName } from "@/lib/dashboard-filter-controls";

export const DEFAULT_FINANCIAL_TIMEZONE = "America/Sao_Paulo";

export function formatBRL(value: number): string {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function formatDate(value: string | null): string {
  if (!value) return "—";
  const key = value.slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(key)) {
    const [year, month, day] = key.split("-");
    return `${day}/${month}/${year}`;
  }
  return value;
}

export function toDateInputValue(value: Date): string {
  const y = value.getFullYear();
  const m = String(value.getMonth() + 1).padStart(2, "0");
  const d = String(value.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function toDateInputValueInTimezone(
  value: Date,
  timezone = DEFAULT_FINANCIAL_TIMEZONE,
): string {
  return format(toZonedTime(value, timezone), "yyyy-MM-dd");
}

export function currentMonthRangeForTimezone(
  timezone = DEFAULT_FINANCIAL_TIMEZONE,
): { periodStart: string; periodEnd: string } {
  const now = toZonedTime(new Date(), timezone);
  const eom = endOfMonth(now);
  return {
    periodStart: `${format(now, "yyyy-MM")}-01`,
    periodEnd: format(eom, "yyyy-MM-dd"),
  };
}

export function currentMonthKeyForTimezone(
  timezone = DEFAULT_FINANCIAL_TIMEZONE,
): string {
  return format(toZonedTime(new Date(), timezone), "yyyy-MM");
}

/** yyyy-MM a partir do início do período (primeiro dia do filtro). */
export function monthKeyFromPeriodStart(periodStart: string | undefined): string | null {
  if (!periodStart || periodStart.length < 7) return null;
  return periodStart.slice(0, 7);
}

/** O intervalo [periodStart, periodEnd] intersecta o mês civil atual no fuso do usuário. */
export function periodRangeTouchesCurrentMonth(
  periodStart: string | undefined,
  periodEnd: string | undefined,
  timezone = DEFAULT_FINANCIAL_TIMEZONE,
): boolean {
  if (!periodStart || !periodEnd) return false;
  const cur = currentMonthRangeForTimezone(timezone);
  return periodStart <= cur.periodEnd && periodEnd >= cur.periodStart;
}

export function formatDateTimeInTimezone(
  value: string | null,
  timezone = DEFAULT_FINANCIAL_TIMEZONE,
): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: timezone,
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(value));
}

export function isoToDateInputValue(value: string | null | undefined): string {
  if (!value) return "";
  const key = value.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(key) ? key : "";
}

export const fieldControlClassName =
  "h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none transition-colors focus:ring-1 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

/** Alinhado à barra de filtros compacta do dashboard */
export const financialDateInputClassName = dashboardFilterNativeDateOrMonthInputClassName;

export const ENTRY_TYPE_LABELS: Record<FinancialEntryType, string> = {
  REVENUE: "Receita",
  EXPENSE: "Despesa",
  WITHDRAWAL: "Retirada",
  ADJUSTMENT: "Ajuste",
};

export const ENTRY_STATUS_LABELS: Record<FinancialEntryStatus, string> = {
  PENDING: "Pendente",
  PAID: "Pago",
  CANCELLED: "Cancelado",
};

export const ENTRY_ORIGIN_LABELS: Record<FinancialEntryOrigin, string> = {
  MANUAL: "Manual",
  IMPORTED: "Importado",
};

export const DRE_GROUP_LABELS: Record<FinancialDreGroup, string> = {
  REVENUE: "Receita",
  DEDUCTION: "Deduções",
  COGS: "CMV",
  VARIABLE_COST: "Custo variável",
  OPERATING_EXPENSE: "Despesa operacional",
  FINANCIAL_EXPENSE: "Despesa financeira",
  WITHDRAWAL: "Retirada",
  OTHER: "Outros",
};

export function TypeBadge({ type }: { type: FinancialEntryType }) {
  const positive = type === "REVENUE";
  return (
    <Badge
      variant="outline"
      className={cn(
        positive
          ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
          : "bg-destructive/10 text-destructive",
      )}
    >
      {ENTRY_TYPE_LABELS[type]}
    </Badge>
  );
}

export function StatusBadge({ status }: { status: FinancialEntryStatus }) {
  return (
    <Badge
      variant="outline"
      className={cn(
        status === "PAID" && "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
        status === "PENDING" && "bg-amber-500/10 text-amber-700 dark:text-amber-300",
        status === "CANCELLED" && "bg-muted text-muted-foreground",
      )}
    >
      {ENTRY_STATUS_LABELS[status]}
    </Badge>
  );
}

export function OriginBadge({ origin }: { origin: FinancialEntryOrigin }) {
  return (
    <Badge
      variant="outline"
      className={origin === "MANUAL" ? "bg-muted text-muted-foreground" : "bg-primary/10 text-primary"}
    >
      {ENTRY_ORIGIN_LABELS[origin]}
    </Badge>
  );
}
