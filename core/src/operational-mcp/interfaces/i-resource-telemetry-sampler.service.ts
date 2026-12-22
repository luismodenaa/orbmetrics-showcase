export const RESOURCE_TELEMETRY_SAMPLER_SERVICE = Symbol("ResourceTelemetrySamplerService");

export interface IResourceTelemetrySamplerService {
  sampleOnce(
    service: string,
    now?: Date,
  ): Promise<{ status: "sampled" | "busy" | "unavailable"; reason?: string }>;
}
