import type {
  AdminSchedulerExecutionDto,
  AdminSchedulerStatusRowDto,
} from "./dto/admin-scheduler-status.dto";

export type SchedulerHealthInput = {
  enabled: boolean;
  schedulerPresent: boolean;
  optionalWhenAbsent: boolean;
  isRunning: boolean;
  latestExecution: AdminSchedulerExecutionDto | null;
  lateByMs: number | null;
  healthGraceMs: number;
  failedRuns24h: number;
  runningForMs: number | null;
  maxRunningMs: number;
};

export function computeSchedulerHealthStatus(
  input: SchedulerHealthInput,
): AdminSchedulerStatusRowDto["healthStatus"] {
  if (!input.enabled) return "unknown";
  if (
    !input.schedulerPresent &&
    input.optionalWhenAbsent &&
    !input.latestExecution &&
    input.failedRuns24h === 0
  ) {
    return "unknown";
  }
  if (!input.schedulerPresent) return "critical";
  if (!input.latestExecution && !input.isRunning) return "unknown";
  if (
    input.latestExecution?.status === "failed" ||
    input.latestExecution?.status === "stalled"
  ) {
    return "critical";
  }
  if (
    input.latestExecution?.status === "running" &&
    (input.runningForMs ?? 0) > input.maxRunningMs
  ) {
    return "critical";
  }
  if (
    (input.lateByMs ?? 0) > input.healthGraceMs &&
    !input.isRunning
  ) {
    return "degraded";
  }
  if (input.failedRuns24h > 0) return "degraded";
  return "healthy";
}

export function schedulerHealthGraceSeconds(input: {
  expectedIntervalSeconds: number;
  healthGraceSeconds?: number;
}): number {
  if (input.healthGraceSeconds !== undefined) {
    return input.healthGraceSeconds;
  }
  return Math.min(
    15 * 60,
    Math.max(60, Math.ceil(input.expectedIntervalSeconds * 0.1)),
  );
}
