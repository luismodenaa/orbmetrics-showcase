import { addDays } from "date-fns";

export const OBSERVABILITY_RETENTION_DEFAULTS = {
  auditEventsDays: 365,
  syncEventsDays: 90,
  jobExecutionsDays: 90,
  schedulerExecutionsDays: 180,
  workerHeartbeatsDays: 30,
} as const;

export function observabilityExpiration(
  envName: string,
  fallbackDays: number,
  from = new Date(),
): Date {
  return addDays(from, readPositiveIntegerEnv(envName, fallbackDays));
}

export function readPositiveIntegerEnv(
  envName: string,
  fallback: number,
): number {
  const parsed = Number.parseInt(process.env[envName]?.trim() ?? "", 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}
