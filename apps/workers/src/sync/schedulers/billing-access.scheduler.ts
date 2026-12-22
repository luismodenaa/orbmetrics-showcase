import { Injectable, Logger } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import * as Sentry from "@sentry/nestjs";
import {
  BillingService,
  SchedulerExecutionRunnerService,
} from "@orbmetrics/core";

@Injectable()
export class BillingAccessScheduler {
  private readonly logger = new Logger(BillingAccessScheduler.name);
  private observationTicks = 0;

  constructor(
    private readonly billingService: BillingService,
    private readonly executionRunner: SchedulerExecutionRunnerService,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE, { name: "billing-marketplace-access" })
  async reconcileMarketplaceAccess(): Promise<void> {
    const persistCheckpoint = this.shouldPersistIdleCheckpoint();
    try {
      await this.executionRunner.runConditionally(
        { schedulerName: "scheduler.billing.marketplace-access" },
        async () => {
          const result = await this.billingService.reconcileMarketplaceAccess();
          const changes =
            result.expiredSubscriptions +
            result.pastDueSubscriptions +
            result.suspendedAccounts +
            result.reactivatedAccounts +
            result.reconnectRequiredAccounts;
          if (!result.skipped && changes > 0) {
            this.logger.log(
              `Billing access expired=${result.expiredSubscriptions} pastDue=${result.pastDueSubscriptions} suspended=${result.suspendedAccounts} reactivated=${result.reactivatedAccounts} reconnectRequired=${result.reconnectRequiredAccounts}`,
            );
          }
          return {
            status: result.skipped ? "skipped" : "completed",
            jobsEnqueued: 0,
            message: result.skipped
              ? "Reconciliação ignorada pela configuração de billing"
              : `changes=${changes}`,
            metadata: result,
            hadWork: changes > 0,
          };
        },
        (outcome) => outcome.hadWork,
        persistCheckpoint,
      );
    } catch (error: unknown) {
      Sentry.captureException(error);
      const message = error instanceof Error ? error.message : "Falha desconhecida";
      this.logger.error(`Falha ao reconciliar acesso dos marketplaces: ${message}`);
    }
  }

  private shouldPersistIdleCheckpoint(): boolean {
    this.observationTicks += 1;
    return this.observationTicks % 5 === 0;
  }
}
