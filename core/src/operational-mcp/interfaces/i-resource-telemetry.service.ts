export const RESOURCE_TELEMETRY_SERVICE = Symbol("ResourceTelemetryService");

export interface IResourceTelemetryService {
  resourceHealth(input: unknown, now?: Date): Promise<Record<string, unknown>>;
}
