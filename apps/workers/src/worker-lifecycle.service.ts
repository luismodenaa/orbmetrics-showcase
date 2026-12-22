import {
  BeforeApplicationShutdown,
  Injectable,
  Logger,
  OnApplicationBootstrap,
} from "@nestjs/common";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import {
  runtimeInstanceId,
  SchedulerExecutionService,
  WorkerHeartbeatService,
  WorkerJobExecutionService,
} from "@orbmetrics/core";
import { resolveWorkerRole } from "./sync/worker-role.config";

const DEFAULT_READY_FILE = "/tmp/orbmetrics-workers-ready";

@Injectable()
export class WorkerLifecycleService
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly logger = new Logger(WorkerLifecycleService.name);
  private readonly startedAt = new Date();
  private readonly instanceId = runtimeInstanceId();
  private readonly workerRole = resolveWorkerRole(process.env.WORKER_ROLE);
  private readonly serviceName = `orbmetrics-workers-${this.workerRole}`;
  private readonly readyFile =
    process.env.WORKER_READY_FILE?.trim() || DEFAULT_READY_FILE;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private schedulerRecoveryTimer: ReturnType<typeof setInterval> | null = null;
  private schedulerRecoveryRunning = false;

  constructor(
    private readonly heartbeatService: WorkerHeartbeatService,
    private readonly jobExecutionService: WorkerJobExecutionService,
    private readonly schedulerExecutionService: SchedulerExecutionService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const heartbeatIntervalMs =
      readPositiveIntegerEnv("WORKER_HEARTBEAT_INTERVAL_SECONDS", 30) * 1_000;
    const jobStaleAfterMs =
      readPositiveIntegerEnv("JOB_EXECUTION_STALE_AFTER_MINUTES", 1_440) *
      60_000;
    const schedulerStaleAfterMs =
      readPositiveIntegerEnv("SCHEDULER_EXECUTION_STALE_AFTER_MINUTES", 15) *
      60_000;
    const heartbeatStaleAfterMs =
      readPositiveIntegerEnv("WORKER_HEARTBEAT_STALE_SECONDS", 90) * 1_000;
    const schedulerRecoveryIntervalMs =
      readPositiveIntegerEnv("SCHEDULER_RECOVERY_INTERVAL_SECONDS", 300) *
      1_000;

    const recoveryResults = await Promise.allSettled([
      this.jobExecutionService.recoverStaleRunning(jobStaleAfterMs),
      this.schedulerExecutionService.recoverStaleRunning(
        schedulerStaleAfterMs,
        heartbeatStaleAfterMs,
      ),
      this.heartbeatService.beatSafe({
        instanceId: this.instanceId,
        serviceName: this.serviceName,
        startedAt: this.startedAt,
        metadata: {
          environment: process.env.NODE_ENV ?? "development",
          role: this.workerRole,
        },
      }),
    ]);
    for (const result of recoveryResults) {
      if (result.status === "rejected") {
        this.logger.warn(
          `Observabilidade indisponível durante o bootstrap: ${String(result.reason)}`,
        );
      }
    }

    this.heartbeatTimer = setInterval(() => {
      void this.heartbeatService.beatSafe({
        instanceId: this.instanceId,
        serviceName: this.serviceName,
        startedAt: this.startedAt,
        metadata: {
          environment: process.env.NODE_ENV ?? "development",
          role: this.workerRole,
        },
      });
    }, heartbeatIntervalMs);
    this.heartbeatTimer.unref();
    this.schedulerRecoveryTimer = setInterval(() => {
      void this.recoverStaleSchedulers(
        schedulerStaleAfterMs,
        heartbeatStaleAfterMs,
      );
    }, schedulerRecoveryIntervalMs);
    this.schedulerRecoveryTimer.unref();

    await mkdir(dirname(this.readyFile), { recursive: true });
    await writeFile(this.readyFile, String(process.pid), "utf-8");
    this.logger.log(`Worker readiness marcada em ${this.readyFile}`);
  }

  async beforeApplicationShutdown(signal?: string): Promise<void> {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.schedulerRecoveryTimer) {
      clearInterval(this.schedulerRecoveryTimer);
      this.schedulerRecoveryTimer = null;
    }
    await Promise.all([
      rm(this.readyFile, { force: true }),
      this.heartbeatService.markStoppedSafe(this.instanceId),
    ]);
    this.logger.log(
      `Worker readiness removida${signal ? ` após ${signal}` : ""}`,
    );
  }

  private async recoverStaleSchedulers(
    staleAfterMs: number,
    heartbeatStaleAfterMs: number,
  ): Promise<void> {
    if (this.schedulerRecoveryRunning) return;
    this.schedulerRecoveryRunning = true;
    try {
      await this.schedulerExecutionService.recoverStaleRunning(
        staleAfterMs,
        heartbeatStaleAfterMs,
      );
    } catch (error) {
      this.logger.warn(
        `Falha ao recuperar SchedulerExecution stale: ${String(error)}`,
      );
    } finally {
      this.schedulerRecoveryRunning = false;
    }
  }
}

function readPositiveIntegerEnv(name: string, fallback: number): number {
  const value = Number.parseInt(process.env[name]?.trim() ?? "", 10);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}
