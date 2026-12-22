import { Injectable, Logger } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import * as Sentry from "@sentry/nestjs";
import {
  BillingService,
  SchedulerExecutionRunnerService,
} from "@orbmetrics/core";

@Injectable()
export class CaktoWebhookScheduler {
  private readonly logger = new Logger(CaktoWebhookScheduler.name);
  private observationTicks = 0;

  constructor(
    private readonly billingService: BillingService,
    private readonly executionRunner: SchedulerExecutionRunnerService,
  ) {}

  @Cron("*/10 * * * * *", {
    name: "cakto-webhook-processing",
    waitForCompletion: true,
  })
  async processPendingWebhooks(): Promise<void> {
    const persistCheckpoint = this.shouldPersistIdleCheckpoint();
    try {
      await this.executionRunner.runConditionally(
        { schedulerName: "scheduler.billing.cakto-webhooks" },
        async () => {
          const result = await this.billingService.processPendingCaktoWebhooks(25);
          if (result.claimed > 0) {
            this.logger.log(
              `Cakto webhooks claimed=${result.claimed} processed=${result.processed} deferred=${result.deferred} manualReview=${result.manualReview}`,
            );
          }
          return {
            status: "completed",
            jobsEnqueued: 0,
            message: `claimed=${result.claimed} processed=${result.processed}`,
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
      this.logger.error(`Falha no processador de webhooks Cakto: ${message}`);
    }
  }

  private shouldPersistIdleCheckpoint(): boolean {
    this.observationTicks += 1;
    return this.observationTicks % 30 === 0;
  }
}
