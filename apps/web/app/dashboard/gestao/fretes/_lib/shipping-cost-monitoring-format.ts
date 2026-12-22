import type {
  ShippingCostCauseHint,
  ShippingCostReviewStatus,
  ShippingCostSystemStatus,
  ShippingPackageMeasurement,
} from "@/lib/types/shipping-cost-monitoring";

export const SYSTEM_STATUS_LABELS: Record<
  ShippingCostSystemStatus,
  string
> = {
  SUSPECTED: "Suspeita",
  CONFIRMED: "Confirmada",
  DISMISSED: "Descartada",
};

export const REVIEW_STATUS_LABELS: Record<
  ShippingCostReviewStatus,
  string
> = {
  PENDING: "Pendente",
  VERIFIED: "Verificada",
  IGNORED: "Ignorada",
};

export const CAUSE_HINT_LABELS: Record<ShippingCostCauseHint, string> = {
  PACKAGE_DIMENSIONS: "Dimensões",
  WEIGHT: "Peso",
  LOGISTIC_MODE: "Modalidade logística",
  DISCOUNT: "Desconto logístico",
  UNKNOWN: "Sem indício conclusivo",
};

export function formatCauseHint(value: ShippingCostCauseHint): string {
  return CAUSE_HINT_LABELS[value] ?? CAUSE_HINT_LABELS.UNKNOWN;
}

export function formatMoneyFromCents(
  value: number | null | undefined,
): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return (value / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

export function formatDateTime(value?: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatLogisticLabel(
  mode?: string | null,
  type?: string | null,
): string {
  const values = [mode, type]
    .filter((value): value is string => Boolean(value?.trim()))
    .map((value) => value.replaceAll("_", " ").toLowerCase());

  if (values.length === 0) return "Logística não informada";
  return values.join(" · ");
}

export function formatPackageMeasurement(
  value?: ShippingPackageMeasurement | null,
): string {
  if (!value) return "Sem medição";

  const dimensions = [
    resolveCentimeters(value.lengthMm, value.lengthCm),
    resolveCentimeters(value.widthMm, value.widthCm),
    resolveCentimeters(value.heightMm, value.heightCm),
  ];
  const hasDimensions = dimensions.every(
    (item) => typeof item === "number" && Number.isFinite(item),
  );
  const parts: string[] = [];

  if (hasDimensions) {
    parts.push(
      `${dimensions
        .map((item) => Number(item).toLocaleString("pt-BR"))
        .join(" × ")} cm`,
    );
  }

  if (
    typeof value.weightGrams === "number" &&
    Number.isFinite(value.weightGrams)
  ) {
    parts.push(
      value.weightGrams >= 1_000
        ? `${(value.weightGrams / 1_000).toLocaleString("pt-BR", {
            maximumFractionDigits: 2,
          })} kg`
        : `${value.weightGrams.toLocaleString("pt-BR")} g`,
    );
  }

  return parts.length > 0 ? parts.join(" · ") : "Sem medição";
}

function resolveCentimeters(
  millimeters?: number | null,
  centimeters?: number | null,
): number | null {
  if (typeof millimeters === "number" && Number.isFinite(millimeters)) {
    return millimeters / 10;
  }
  if (typeof centimeters === "number" && Number.isFinite(centimeters)) {
    return centimeters;
  }
  return null;
}

export function hasPackageChange(
  previous?: ShippingPackageMeasurement | null,
  current?: ShippingPackageMeasurement | null,
): boolean {
  if (!previous || !current) return false;
  return (
    measurementChanged(
      resolveCentimeters(previous.heightMm, previous.heightCm),
      resolveCentimeters(current.heightMm, current.heightCm),
    ) ||
    measurementChanged(
      resolveCentimeters(previous.widthMm, previous.widthCm),
      resolveCentimeters(current.widthMm, current.widthCm),
    ) ||
    measurementChanged(
      resolveCentimeters(previous.lengthMm, previous.lengthCm),
      resolveCentimeters(current.lengthMm, current.lengthCm),
    ) ||
    measurementChanged(previous.weightGrams, current.weightGrams)
  );
}

function measurementChanged(
  previous: number | null | undefined,
  current: number | null | undefined,
): boolean {
  return (
    typeof previous === "number" &&
    Number.isFinite(previous) &&
    typeof current === "number" &&
    Number.isFinite(current) &&
    previous !== current
  );
}
