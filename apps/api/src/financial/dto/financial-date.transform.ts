import { BadRequestException } from "@nestjs/common";

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function parseDateOnlyToUtcKey(value: unknown): Date | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (value instanceof Date) return value;
  if (typeof value !== "string" || !DATE_ONLY_RE.test(value)) {
    throw new BadRequestException("Data deve estar no formato YYYY-MM-DD");
  }
  return new Date(`${value}T00:00:00.000Z`);
}

export function parseNullableDateOnlyToUtcKey(
  value: unknown,
): Date | null | undefined {
  if (value === null) return null;
  return parseDateOnlyToUtcKey(value);
}

export function parseDateOnlyToUtcEndKey(value: unknown): Date | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (value instanceof Date) return value;
  if (typeof value !== "string" || !DATE_ONLY_RE.test(value)) {
    throw new BadRequestException("Data deve estar no formato YYYY-MM-DD");
  }
  return new Date(`${value}T23:59:59.999Z`);
}
