import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import {
  OPERATIONAL_TELEMETRY_OPTIONS,
  OperationalTelemetryOptions,
} from "../interfaces/operational-telemetry.options";
import {
  IResourceTelemetrySamplerService,
  RESOURCE_TELEMETRY_SAMPLER_SERVICE,
} from "../interfaces/i-resource-telemetry-sampler.service";
import {
  ISqlTelemetrySamplerService,
  SQL_TELEMETRY_SAMPLER_SERVICE,
} from "../interfaces/i-sql-telemetry-sampler.service";

/** Fixed cadence, no overlapping ticks, bounded pool, no interaction with job state. */
@Injectable()
export class OperationalTelemetryRuntime implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OperationalTelemetryRuntime.name);
  private timer: ReturnType<typeof setInterval> | undefined;
  private running = false;
  private stopped = false;
  private pending: Promise<void> | undefined;
  private nextSqlAt = 0;

  constructor(
    @Inject(RESOURCE_TELEMETRY_SAMPLER_SERVICE)
    private readonly resources: IResourceTelemetrySamplerService,
    @Inject(SQL_TELEMETRY_SAMPLER_SERVICE) private readonly sql: ISqlTelemetrySamplerService,
    @Inject(OPERATIONAL_TELEMETRY_OPTIONS) private readonly options: OperationalTelemetryOptions,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => {
      if (!this.running) {
        this.pending = this.tick();
      }
    }, 60_000);
    this.timer.unref();
    this.pending = this.tick();
  }

  async tick(now = new Date()): Promise<void> {
    if (this.stopped || this.running || !Number.isFinite(now.getTime())) {
      return;
    }
    this.running = true;
    try {
      const resource = await this.resources.sampleOnce(this.options.service, now);
      if (resource.status === "unavailable") {
        this.logger.warn("Operational process sample unavailable");
      }
      if (this.options.sql && now.getTime() >= this.nextSqlAt) {
        this.nextSqlAt = now.getTime() + 300_000;
        const result = await this.sql.sampleOnce(now);
        if (result.status === "unavailable") {
          this.logger.warn("Operational SQL sample unavailable");
        }
      }
    } catch {
      // Never expose driver errors, credentials or change API/worker outcomes.
      this.logger.warn("Operational telemetry sample unavailable");
    } finally {
      this.running = false;
    }
  }

  async onModuleDestroy() {
    this.stopped = true;
    if (this.timer) {
      clearInterval(this.timer);
    }
    await this.pending;
  }
}
