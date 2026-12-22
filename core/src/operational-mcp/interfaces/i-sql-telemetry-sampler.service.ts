export const SQL_TELEMETRY_SAMPLER_SERVICE = Symbol("SqlTelemetrySamplerService");

export interface ISqlTelemetrySamplerService {
  sampleOnce(now?: Date): Promise<{ status: "sampled" | "busy" | "unavailable"; reason?: string }>;
}
