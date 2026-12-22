export const INCIDENT_FRESHNESS_SERVICE = Symbol("IncidentFreshnessService");

export interface IIncidentFreshnessService {
  incidentSummary(input: unknown, now?: Date): Promise<Record<string, unknown>>;
  dataFreshness(input: unknown, now?: Date): Promise<Record<string, unknown>>;
}
