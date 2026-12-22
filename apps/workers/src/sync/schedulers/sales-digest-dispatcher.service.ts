import { Injectable, Logger } from "@nestjs/common";
import { InjectQueue } from "@nestjs/bullmq";
import { Queue } from "bullmq";
import {
  digestTimeSlotMatches,
  localCalendarDateKey,
  SYNC_QUEUES,
  UserPreferencesRepository,
} from "@orbmetrics/core";
import type {
  SalesDigestJobData,
  SchedulerRunResult,
} from "../sync-job.types";

export type SalesDigestDispatchOptions = {
  /** Ignora janela de 15 min e dedupe do dia (execução manual no admin). */
  force?: boolean;
};

@Injectable()
export class SalesDigestDispatcherService {
  private readonly logger = new Logger(SalesDigestDispatcherService.name);

  constructor(
    @InjectQueue(SYNC_QUEUES.SALES_DIGEST)
    private readonly salesDigestQueue: Queue,
    private readonly userPreferencesRepository: UserPreferencesRepository,
  ) {}

  scheduleSalesDigestDispatch(
    options: SalesDigestDispatchOptions = {},
  ): Promise<SchedulerRunResult> {
    return this.dispatchSalesDigests(options);
  }

  async dispatchSalesDigests(
    options: SalesDigestDispatchOptions = {},
  ): Promise<SchedulerRunResult> {
    const { force = false } = options;
    const users = await this.userPreferencesRepository.findEligibleSalesDigestUsers();
    const now = new Date();
    let enqueued = 0;
    let morningCandidates = 0;
    let eveningCandidates = 0;

    for (const u of users) {
      const tz = u.timezone ?? "America/Sao_Paulo";
      const todayKey = localCalendarDateKey(now, tz);

      if (u.salesDigestMorningEnabled) {
        morningCandidates += 1;
        const shouldSend =
          force ||
          (digestTimeSlotMatches(now, tz, u.salesDigestMorningLocalTime) &&
            u.salesDigestLastMorningSentFor !== todayKey);

        if (shouldSend) {
          const runKey = force
            ? `manual:morning:${todayKey}:${now.getTime()}`
            : undefined;
          const jobId = force
            ? `sales-digest-${u.id}-morning-${todayKey}-manual-${now.getTime()}`
            : `sales-digest-${u.id}-morning-${todayKey}`;
          if (
            await this.enqueueDigest(jobId, {
              userId: u.id,
              slot: "morning",
              runKey,
            })
          ) {
            enqueued += 1;
          }
        }
      }

      if (u.salesDigestEveningEnabled) {
        eveningCandidates += 1;
        const shouldSend =
          force ||
          (digestTimeSlotMatches(now, tz, u.salesDigestEveningLocalTime) &&
            u.salesDigestLastEveningSentFor !== todayKey);

        if (shouldSend) {
          const runKey = force
            ? `manual:evening:${todayKey}:${now.getTime()}`
            : undefined;
          const jobId = force
            ? `sales-digest-${u.id}-evening-${todayKey}-manual-${now.getTime()}`
            : `sales-digest-${u.id}-evening-${todayKey}`;
          if (
            await this.enqueueDigest(jobId, {
              userId: u.id,
              slot: "evening",
              runKey,
            })
          ) {
            enqueued += 1;
          }
        }
      }
    }

    if (enqueued > 0) {
      this.logger.log(
        `sales digest dispatcher enqueued=${enqueued} force=${force} eligibleUsers=${users.length}`,
      );
    }

    return {
      status: enqueued > 0 ? "completed" : "skipped",
      jobsEnqueued: enqueued,
      message:
        enqueued > 0
          ? force
            ? `Execução manual: ${enqueued} resumo(s) enfileirado(s) (manhã/noite conforme preferências).`
            : `${enqueued} resumo(s) enfileirado(s) para o slot atual.`
          : force
            ? "Nenhum novo resumo precisou ser enfileirado."
            : "Nenhum envio no slot atual (horário, dedupe do dia ou preferências).",
      metadata: {
        force,
        eligibleUsers: users.length,
        morningEnabled: morningCandidates,
        eveningEnabled: eveningCandidates,
      },
    };
  }

  private async enqueueDigest(
    jobId: string,
    data: SalesDigestJobData,
  ): Promise<boolean> {
    const existing = await this.salesDigestQueue.getJob(jobId);
    if (existing) {
      if ((await existing.getState()) !== "failed") return false;
      await existing.retry();
      return true;
    }

    await this.salesDigestQueue.add("sales_digest_send", data, {
      attempts: 4,
      backoff: { type: "exponential", delay: 15_000 },
      jobId,
      removeOnComplete: { age: 2 * 24 * 60 * 60 },
      removeOnFail: false,
    });
    return true;
  }
}
