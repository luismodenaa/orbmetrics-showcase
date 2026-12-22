import { Injectable, Logger } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import * as Sentry from "@sentry/nestjs";
import {
  BillingService,
  SchedulerExecutionRunnerService,
} from "@orbmetrics/core";

@Injectable()
export class BillingProviderSyncScheduler {
  private readonly logger = new Logger(BillingProviderSyncScheduler.name);
  private observationTicks = 0;

  constructor(
    private readonly billingService: BillingService,
    private readonly executionRunner: SchedulerExecutionRunnerService,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE, {
    name: "billing-provider-sync",
    waitForCompletion: true,
  })
  async processPendingOperations(): Promise<void> {
    const persistCheckpoint = this.shouldPersistIdleCheckpoint();
    try {
      await this.executionRunner.runConditionally(
        { schedulerName: "scheduler.billing.provider-sync" },
        async () => {
          const result =
            await this.billingService.processPendingProviderOperations(10);
          if (result.claimed > 0) {
            this.logger.log(
              `Billing provider sync claimed=${result.claimed} completed=${result.completed} deferred=${result.deferred} manualReview=${result.manualReview}`,
            );
          }
          return {
            status: "completed",
            jobsEnqueued: 0,
            message: `claimed=${result.claimed} completed=${result.completed}`,
            metadata: result,
            hadWork: result.claimed > 0,
          };
        },
        (outcome) => outcome.hadWork,
        persistCheckpoint,
      );
    } catch (error: unknown) {
      Sentry.captureException(error);
      const message = error instanceof Error ? error.message : "Falha desconhecida";
      this.logger.error(`Falha no sincronizador da Cakto: ${message}`);
    }
  }

  private shouldPersistIdleCheckpoint(): boolean {
    this.observationTicks += 1;
    return this.observationTicks % 5 === 0;
  }
}
