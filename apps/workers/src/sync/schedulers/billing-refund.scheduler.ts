import { Injectable, Logger } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import * as Sentry from "@sentry/nestjs";
import {
  BillingService,
  SchedulerExecutionRunnerService,
} from "@orbmetrics/core";

@Injectable()
export class BillingRefundScheduler {
  private readonly logger = new Logger(BillingRefundScheduler.name);
  private observationTicks = 0;

  constructor(
    private readonly billingService: BillingService,
    private readonly executionRunner: SchedulerExecutionRunnerService,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE, { name: "cakto-orphan-refunds" })
  async processOrphanPayments(): Promise<void> {
    const persistCheckpoint = this.shouldPersistIdleCheckpoint();
    try {
      await this.executionRunner.runConditionally(
        { schedulerName: "scheduler.billing.orphan-refunds" },
        async () => {
          const result = await this.billingService.processPendingOrphanRefunds(10);
          if (result.claimed > 0) {
            this.logger.log(
              `Cakto órfãos claimed=${result.claimed} resolved=${result.resolved} refundRequested=${result.refundRequested} alreadyRefunded=${result.alreadyRefunded} deferred=${result.deferred} manualReview=${result.manualReview}`,
            );
          }
          return {
            status: "completed",
            jobsEnqueued: 0,
            message: `claimed=${result.claimed} resolved=${result.resolved}`,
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
      this.logger.error(`Falha no reconciliador de pagamentos Cakto: ${message}`);
    }
  }

  private shouldPersistIdleCheckpoint(): boolean {
    this.observationTicks += 1;
    return this.observationTicks % 5 === 0;
  }
}
