import { ResourceSample, ResourceSampleFilter } from "./resource-telemetry.types";

export const RESOURCE_TELEMETRY_REPOSITORY = Symbol("ResourceTelemetryRepository");

export interface IResourceTelemetryRepository {
  findSamples(filter: ResourceSampleFilter): Promise<ResourceSample[]>;
  writeSampleAndPrune(sample: Omit<ResourceSample, "id">): Promise<void>;
}
