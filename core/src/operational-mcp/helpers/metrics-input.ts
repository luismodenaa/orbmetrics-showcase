const DAY = 86_400_000;
export const OPERATIONAL_RESOURCE_SERVICES = [
  "orbmetrics-api",
  "orbmetrics-workers-realtime",
  "orbmetrics-workers-heavy",
] as const;
export const OPERATIONAL_SQL_SORTS = ["total_time", "mean_time", "calls", "reads"] as const;

export function parseMetricsInput(input: unknown, kind: "sql" | "resource", now = new Date()) {
  const invalid = () => new Error("Invalid operational metrics input");
  if (
    !input ||
    typeof input !== "object" ||
    Object.getPrototypeOf(input) !== Object.prototype ||
    !Number.isFinite(now.getTime())
  ) {
    throw invalid();
  }
  const values: Record<string, unknown> = {};
  for (const key of Reflect.ownKeys(input)) {
    if (
      typeof key !== "string" ||
      !["period", "limit", kind === "sql" ? "sortBy" : "service"].includes(key)
    ) {
      throw invalid();
    }
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) {
      throw invalid();
    }
    values[key] = descriptor.value;
  }
  let from = new Date(now.getTime() - DAY),
    to = now;
  if (values.period !== undefined) {
    const p = values.period;
    if (
      !p ||
      typeof p !== "object" ||
      Object.getPrototypeOf(p) !== Object.prototype ||
      Reflect.ownKeys(p).length !== 2
    ) {
      throw invalid();
    }
    const readDate = (key: string) => {
      const descriptor = Object.getOwnPropertyDescriptor(p, key);
      const value: unknown =
        descriptor && "value" in descriptor && descriptor.enumerable ? descriptor.value : undefined;
      if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)) {
        throw invalid();
      }
      const date = new Date(value);
      if (!Number.isFinite(date.getTime()) || date.toISOString() !== value) {
        throw invalid();
      }
      return date;
    };
    from = readDate("from");
    to = readDate("to");
  }
  if (from >= to || to > now || to.getTime() - from.getTime() > 7 * DAY) {
    throw invalid();
  }
  const limit = values.limit === undefined ? 50 : values.limit;
  if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw invalid();
  }
  const sortBy = values.sortBy === undefined ? "total_time" : values.sortBy;
  if (kind === "sql" && !OPERATIONAL_SQL_SORTS.some((s) => s === sortBy)) {
    throw invalid();
  }
  const service = values.service;
  if (
    kind === "resource" &&
    service !== undefined &&
    !OPERATIONAL_RESOURCE_SERVICES.some((s) => s === service)
  ) {
    throw invalid();
  }
  return {
    from,
    to,
    limit,
    sortBy: sortBy as (typeof OPERATIONAL_SQL_SORTS)[number],
    service: service as (typeof OPERATIONAL_RESOURCE_SERVICES)[number] | undefined,
  };
}

export function metricsEnvelope(now: Date, from: Date, to: Date, sources: string[]) {
  return {
    observedAt: now.toISOString(),
    period: { from: from.toISOString(), to: to.toISOString() },
    sources,
    facts: [] as string[],
    hypotheses: [] as string[],
    nextSteps: [] as string[],
  };
}
