import { RESOURCE_TELEMETRY_REPOSITORY } from "./interfaces/i-resource-telemetry.repository";
import { TOP_SQL_REPOSITORY } from "./interfaces/i-top-sql.repository";
import { RESOURCE_TELEMETRY_SAMPLER_SERVICE } from "./interfaces/i-resource-telemetry-sampler.service";
import { SQL_TELEMETRY_SAMPLER_SERVICE } from "./interfaces/i-sql-telemetry-sampler.service";
import { DynamicModule, Logger, Module } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { OPERATIONAL_RESOURCE_SERVICES } from "./helpers/metrics-input";
import {
  OPERATIONAL_TELEMETRY_OPTIONS,
  OperationalTelemetryOptions,
} from "./interfaces/operational-telemetry.options";
import { OperationalSamplingDatabase } from "./repositories/sampling-database.repository";
import { ResourceTelemetryRepository } from "./repositories/resource-telemetry.repository";
import { TopSqlRepository } from "./repositories/top-sql.repository";
import { OperationalTelemetryRuntime } from "./services/operational-telemetry-runtime.service";
import { ResourceTelemetrySamplerService } from "./services/resource-telemetry-sampler.service";
import { SqlTelemetrySamplerService } from "./services/sql-telemetry-sampler.service";

@Module({})
export class OperationalTelemetryModule {
  static forWorker(): DynamicModule {
    const role = process.env.WORKER_ROLE;
    if (role !== "heavy" && role !== "realtime") {
      return { module: OperationalTelemetryModule };
    }
    return this.forService(
      role === "heavy" ? "orbmetrics-workers-heavy" : "orbmetrics-workers-realtime",
    );
  }

  static forService(service: OperationalTelemetryOptions["service"]): DynamicModule {
    if (!OPERATIONAL_RESOURCE_SERVICES.some((value) => value === service)) {
      throw new Error("Invalid telemetry service");
    }

    // No pool, timer or connection is created while disabled.
    if (process.env.OPERATIONAL_TELEMETRY_ENABLED !== "true") {
      return { module: OperationalTelemetryModule };
    }

    if (!process.env.OPERATIONAL_TELEMETRY_DATABASE_URL) {
      Logger.warn(
        "Operational telemetry disabled: dedicated database configuration is missing",
        "OperationalTelemetryModule",
      );
      return { module: OperationalTelemetryModule };
    }

    return {
      module: OperationalTelemetryModule,
      providers: [
        OperationalSamplingDatabase,
        { provide: PrismaService, useExisting: OperationalSamplingDatabase },
        {
          provide: OPERATIONAL_TELEMETRY_OPTIONS,
          useValue: {
            service,
            sql:
              service === "orbmetrics-workers-realtime" &&
              process.env.OPERATIONAL_SQL_SAMPLING_ENABLED === "true",
          } satisfies OperationalTelemetryOptions,
        },
        ResourceTelemetryRepository,
        { provide: RESOURCE_TELEMETRY_REPOSITORY, useExisting: ResourceTelemetryRepository },
        ResourceTelemetrySamplerService,
        {
          provide: RESOURCE_TELEMETRY_SAMPLER_SERVICE,
          useExisting: ResourceTelemetrySamplerService,
        },
        TopSqlRepository,
        { provide: TOP_SQL_REPOSITORY, useExisting: TopSqlRepository },
        SqlTelemetrySamplerService,
        { provide: SQL_TELEMETRY_SAMPLER_SERVICE, useExisting: SqlTelemetrySamplerService },
        OperationalTelemetryRuntime,
      ],
    };
  }
}
