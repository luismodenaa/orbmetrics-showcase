import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { BullModule } from "@nestjs/bullmq";
import {
  PrismaModule,
  CacheModule,
  IntegrationsModule,
  MarketplaceAccountsModule,
  OrdersModule,
  ItemsModule,
  SnapshotsModule,
  NotificationsModule,
  ObservabilityModule,
  SchedulerExecutionsModule,
  WorkerObservabilityModule,
} from "@orbmetrics/core";
import { SyncModule } from "./sync/sync.module";
import { WorkerLifecycleService } from "./worker-lifecycle.service";
import { OperationalTelemetryModule } from "@orbmetrics/core/operational-mcp/operational-telemetry.module";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ["../../.env", ".env"] }),
    BullModule.forRoot({
      connection: {
        host: process.env.REDIS_HOST ?? "localhost",
        port: parseInt(process.env.REDIS_PORT ?? "6380", 10),
      },
    }),
    PrismaModule,
    OperationalTelemetryModule.forWorker(),
    CacheModule,
    IntegrationsModule,
    MarketplaceAccountsModule,
    OrdersModule,
    ItemsModule,
    SnapshotsModule,
    NotificationsModule,
    ObservabilityModule,
    SchedulerExecutionsModule,
    WorkerObservabilityModule,
    SyncModule,
  ],
  providers: [WorkerLifecycleService],
})
export class AppModule {}
