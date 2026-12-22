import { IResourceTelemetrySamplerService } from "../interfaces/i-resource-telemetry-sampler.service";
import { Inject, Injectable, Optional } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { OPERATIONAL_RESOURCE_SERVICES } from "../helpers/metrics-input";
import { safeOperationalVersion } from "../helpers/safe-output";
import {
  IResourceTelemetryRepository,
  RESOURCE_TELEMETRY_REPOSITORY,
} from "../interfaces/i-resource-telemetry.repository";
import {
  IResourceMetricsProvider,
  RESOURCE_METRICS_PROVIDER,
} from "../interfaces/i-resource-metrics.provider";

const nodeProcessMetrics: IResourceMetricsProvider = {
  cpuUsage: () => process.cpuUsage(),
  memoryUsage: () => process.memoryUsage(),
  monotonicNanoseconds: () => process.hrtime.bigint(),
  now: () => new Date(),
  instanceId: () => randomUUID(),
  serviceVersion: () => safeOperationalVersion(process.env.APP_VERSION),
};

/** A separately scheduled collector. It is deliberately not registered in the MCP tool path. */
@Injectable()
export class ResourceTelemetrySamplerService implements IResourceTelemetrySamplerService {
  private readonly metrics: IResourceMetricsProvider;
  private readonly instanceId: string;
  private readonly startedAt: Date;
  private readonly startMonotonicNs: bigint;
  private readonly version: string | null;
  private running = false;

  constructor(
    @Inject(RESOURCE_TELEMETRY_REPOSITORY)
    private readonly repository: IResourceTelemetryRepository,
    @Optional() @Inject(RESOURCE_METRICS_PROVIDER) metrics?: IResourceMetricsProvider,
  ) {
    this.metrics = metrics ?? nodeProcessMetrics;
    this.instanceId = this.metrics.instanceId();
    this.startedAt = this.metrics.now();
    this.startMonotonicNs = this.metrics.monotonicNanoseconds();
    this.version = this.metrics.serviceVersion();
  }

  async sampleOnce(service: string, now?: Date) {
    if (!OPERATIONAL_RESOURCE_SERVICES.some((allowed) => allowed === service)) {
      return { status: "unavailable" as const, reason: "SERVICE_NOT_ALLOWED" as const };
    }
    if (this.running) {
      return { status: "busy" as const };
    }
    const sampledAt = now ?? this.metrics.now();
    if (
      !(sampledAt instanceof Date) ||
      !Number.isFinite(sampledAt.getTime()) ||
      sampledAt < this.startedAt
    ) {
      return { status: "unavailable" as const, reason: "INVALID_SAMPLE_TIME" as const };
    }
    this.running = true;
    try {
      const cpu = this.metrics.cpuUsage();
      const memory = this.metrics.memoryUsage();
      const elapsedNs = this.metrics.monotonicNanoseconds() - this.startMonotonicNs;
      const values = [cpu.user, cpu.system, memory.rss, memory.heapUsed, memory.heapTotal];
      if (elapsedNs < 0n || values.some((value) => !Number.isSafeInteger(value) || value < 0)) {
        return { status: "unavailable" as const, reason: "INVALID_PROCESS_METRICS" as const };
      }
      const elapsedMicros = elapsedNs / 1_000n;
      await this.repository.writeSampleAndPrune({
        sampledAt,
        service,
        instanceId: this.instanceId,
        startedAt: this.startedAt,
        serviceVersion: this.version,
        cpuUserMicros: BigInt(cpu.user),
        cpuSystemMicros: BigInt(cpu.system),
        elapsedMicros,
        rssBytes: BigInt(memory.rss),
        heapUsedBytes: BigInt(memory.heapUsed),
        heapTotalBytes: BigInt(memory.heapTotal),
      });
      return { status: "sampled" as const };
    } catch {
      return { status: "unavailable" as const, reason: "SAMPLE_FAILED" as const };
    } finally {
      this.running = false;
    }
  }
}
