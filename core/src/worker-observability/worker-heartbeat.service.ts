import { Injectable, Logger } from "@nestjs/common";
import { hostname } from "node:os";
import {
  OBSERVABILITY_RETENTION_DEFAULTS,
  observabilityExpiration,
} from "../observability/observability-retention";
import { toSanitizedJson } from "../observability/observability-sanitizer";
import { WorkerHeartbeatRepository } from "./worker-heartbeat.repository";

export type WorkerHeartbeatStatus = {
  instanceId: string;
  serviceName: string;
  status: "healthy" | "stale" | "stopped";
  reportedStatus: string;
  serviceVersion: string | null;
  hostname: string;
  processId: number;
  startedAt: Date;
  lastHeartbeatAt: Date;
  stoppedAt: Date | null;
  metadata: unknown;
};

@Injectable()
export class WorkerHeartbeatService {
  private readonly logger = new Logger(WorkerHeartbeatService.name);

  constructor(private readonly repository: WorkerHeartbeatRepository) {}

  async beatSafe(input: {
    instanceId: string;
    serviceName: string;
    startedAt: Date;
    metadata?: unknown;
  }): Promise<void> {
    const now = new Date();
    try {
      await this.repository.upsert({
        instanceId: input.instanceId,
        serviceName: input.serviceName,
        status: "running",
        serviceVersion:
          process.env.APP_VERSION?.trim() ||
          process.env.npm_package_version?.trim() ||
          null,
        hostname: hostname(),
        processId: process.pid,
        startedAt: input.startedAt,
        lastHeartbeatAt: now,
        stoppedAt: null,
        metadata: toSanitizedJson(input.metadata),
        expiresAt: observabilityExpiration(
          "WORKER_HEARTBEAT_RETENTION_DAYS",
          OBSERVABILITY_RETENTION_DEFAULTS.workerHeartbeatsDays,
          now,
        ),
      });
    } catch (error) {
      this.logger.warn(`Falha ao persistir heartbeat: ${String(error)}`);
    }
  }

  async markStoppedSafe(instanceId: string): Promise<void> {
    try {
      await this.repository.markStopped(instanceId, new Date());
    } catch (error) {
      this.logger.warn(`Falha ao encerrar heartbeat ${instanceId}: ${String(error)}`);
    }
  }

  async listStatus(staleAfterMs: number): Promise<WorkerHeartbeatStatus[]> {
    const now = Date.now();
    const rows = await this.repository.findRecent();
    return rows.map((row) => ({
      instanceId: row.instanceId,
      serviceName: row.serviceName,
      status:
        row.status === "stopped"
          ? "stopped"
          : now - row.lastHeartbeatAt.getTime() > staleAfterMs
            ? "stale"
            : "healthy",
      reportedStatus: row.status,
      serviceVersion: row.serviceVersion,
      hostname: row.hostname,
      processId: row.processId,
      startedAt: row.startedAt,
      lastHeartbeatAt: row.lastHeartbeatAt,
      stoppedAt: row.stoppedAt,
      metadata: row.metadata,
    }));
  }

  async purgeExpired(
    batchSize = 500,
    maxBatches = 20,
  ): Promise<{
    workerHeartbeatsDeleted: number;
    heartbeatPurgeLimitReached: boolean;
  }> {
    const expiresBefore = new Date();
    let workerHeartbeatsDeleted = 0;
    let batches = 0;
    while (batches < maxBatches) {
      const ids = await this.repository.findExpiredIds(expiresBefore, batchSize);
      if (ids.length === 0) break;
      workerHeartbeatsDeleted += await this.repository.deleteExpiredByIds(ids);
      batches += 1;
      if (ids.length < batchSize) break;
    }
    return {
      workerHeartbeatsDeleted,
      heartbeatPurgeLimitReached: batches === maxBatches,
    };
  }
}
