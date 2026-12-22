import type { OPERATIONAL_RESOURCE_SERVICES } from "../helpers/metrics-input";

export const OPERATIONAL_TELEMETRY_OPTIONS = Symbol("OPERATIONAL_TELEMETRY_OPTIONS");
export type OperationalTelemetryOptions = {
  service: (typeof OPERATIONAL_RESOURCE_SERVICES)[number];
  sql: boolean;
};
