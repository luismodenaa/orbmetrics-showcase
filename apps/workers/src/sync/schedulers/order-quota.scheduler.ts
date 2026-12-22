import { Injectable, Logger } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import * as Sentry from "@sentry/nestjs";
import { existsSync } from "node:fs";
import {
  OrderQuotaService,
  SchedulerExecutionRunnerService,
} from "@orbmetrics/core";

/**
 * Mantém a medição da cota mensal de pedidos: backfill retomável do mês corrente (checkpoint durável por owner) e,
 * depois dele, reconciliação limitada de contadores desviados. Não chama marketplaces e nunca altera contas ou jobs.
 */
@Injectable()
export class OrderQuotaScheduler {
  private readonly logger = new Logger(OrderQuotaScheduler.name);
  private observationTicks = 0;

  constructor(
    private readonly orderQuotaService: OrderQuotaService,
    private readonly executionRunner: SchedulerExecutionRunnerService,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE, { name: "order-quota-maintenance" })
  async maintain(): Promise<void> {
    const cutoverFile = process.env.ORDER_QUOTA_WORKER_CUTOVER_FILE;
    if (cutoverFile && !existsSync(cutoverFile)) return;

    this.observationTicks += 1;
    const persistCheckpoint = this.observationTicks % 5 === 0;
    try {
      await this.executionRunner.runConditionally(
        { schedulerName: "scheduler.order-quota.maintenance" },
        async () => {
          const result = await this.orderQuotaService.runMaintenance(new Date());
          const changes = result.backfillOwners + result.reconciledOwners;
          if (changes > 0) {
            this.logger.log(
              `Cota de pedidos periodo=${result.periodKey} backfill=${result.backfillOwners} concluido=${result.backfillCompleted} reconciliados=${result.reconciledOwners}`,
            );
          }
          return {
            status: "completed",
            jobsEnqueued: 0,
            message: `changes=${changes}`,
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
      this.logger.error(`Falha na manutenção da cota de pedidos: ${message}`);
    }
  }
}
