import { InjectQueue } from "@nestjs/bullmq";
import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
  Optional,
} from "@nestjs/common";
import {
  CacheService,
  NotificationService,
  SYNC_QUEUES,
} from "@orbmetrics/core";
import type { Queue } from "bullmq";
import { freemem, loadavg, totalmem } from "node:os";
import { getHeapStatistics } from "node:v8";
import { resolveWorkerRole } from "../worker-role.config";

const DEFAULT_SAMPLE_INTERVAL_SECONDS = 30;
const DEFAULT_ALERT_THRESHOLD_PERCENT = 80;
const DEFAULT_RECOVERY_THRESHOLD_PERCENT = 70;
const DEFAULT_CONSECUTIVE_SAMPLES = 2;
const DEFAULT_COOLDOWN_SECONDS = 30 * 60;
const ALERT_DEDUPE_KEY = "workers:memory-monitor:heap-critical";

type MemorySnapshot = {
  heapPercent: number;
  heapUsedBytes: number;
  heapLimitBytes: number;
  rssBytes: number;
  externalBytes: number;
  arrayBuffersBytes: number;
};

@Injectable()
export class WorkerMemoryMonitorService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(WorkerMemoryMonitorService.name);
  private timer: ReturnType<typeof setInterval> | null = null;
  private consecutiveHighSamples = 0;
  private alertOpen = false;

  constructor(
    private readonly notificationService: NotificationService,
    private readonly cacheService: CacheService,
    @InjectQueue(SYNC_QUEUES.WEBHOOK_INGEST)
    private readonly webhookQueue: Queue,
    @InjectQueue(SYNC_QUEUES.PROMOTIONS_RECONCILE)
    private readonly promotionsQueue: Queue,
    @Optional()
    @InjectQueue(SYNC_QUEUES.WEBHOOK_MERCADO_LIVRE_INGEST)
    private readonly mercadoLivreWebhookQueue?: Queue,
    @Optional()
    @InjectQueue(SYNC_QUEUES.WEBHOOK_SHOPEE_INGEST)
    private readonly shopeeWebhookQueue?: Queue,
    @Optional()
    @InjectQueue(SYNC_QUEUES.WEBHOOK_PROMOTIONS_INGEST)
    private readonly promotionsWebhookQueue?: Queue,
  ) {}

  onApplicationBootstrap(): void {
    if (!readBooleanEnv("WORKER_HEAP_MONITOR_ENABLED", true)) return;

    const intervalMs =
      readPositiveIntegerEnv(
        "WORKER_HEAP_SAMPLE_INTERVAL_SECONDS",
        DEFAULT_SAMPLE_INTERVAL_SECONDS,
      ) * 1_000;
    this.timer = setInterval(() => void this.sampleSafe(), intervalMs);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async sampleSafe(): Promise<void> {
    try {
      await this.sample();
    } catch (error) {
      this.logger.warn(`Monitor de heap indisponível: ${String(error)}`);
    }
  }

  private async sample(): Promise<void> {
    const snapshot = readMemorySnapshot();
    const alertThreshold = readPercentEnv(
      "WORKER_HEAP_ALERT_THRESHOLD_PERCENT",
      DEFAULT_ALERT_THRESHOLD_PERCENT,
    );
    const recoveryThreshold = Math.min(
      alertThreshold - 1,
      readPercentEnv(
        "WORKER_HEAP_RECOVERY_THRESHOLD_PERCENT",
        DEFAULT_RECOVERY_THRESHOLD_PERCENT,
      ),
    );

    if (snapshot.heapPercent < recoveryThreshold) {
      this.consecutiveHighSamples = 0;
      this.alertOpen = false;
      return;
    }
    if (snapshot.heapPercent < alertThreshold) {
      this.consecutiveHighSamples = 0;
      return;
    }

    this.consecutiveHighSamples += 1;
    const requiredSamples = readPositiveIntegerEnv(
      "WORKER_HEAP_ALERT_CONSECUTIVE_SAMPLES",
      DEFAULT_CONSECUTIVE_SAMPLES,
    );
    if (this.alertOpen || this.consecutiveHighSamples < requiredSamples) return;

    const cooldownSeconds = readPositiveIntegerEnv(
      "WORKER_HEAP_ALERT_COOLDOWN_SECONDS",
      DEFAULT_COOLDOWN_SECONDS,
    );
    const acquired = await this.acquireAlertCooldown(cooldownSeconds);
    if (!acquired) return;

    this.alertOpen = true;
    const queueCounts = await this.readQueueCounts();
    await this.notificationService.sendDiscordAlert({
      channel: "critical",
      level: "critical",
      title: "Heap crítico no worker",
      description:
        "O heap permaneceu acima do limite em amostras consecutivas. O processo pode sofrer OOM e reiniciar.",
      fields: [
        {
          name: "Worker",
          value: `role=${process.env.WORKER_ROLE?.trim() || "all"}\nversion=${process.env.APP_VERSION?.trim() || "unknown"}\npid=${process.pid}\nuptime=${Math.round(process.uptime())}s`,
          inline: true,
        },
        {
          name: "Memória do processo",
          value: `heap=${snapshot.heapPercent.toFixed(1)}% (${toMiB(snapshot.heapUsedBytes)}/${toMiB(snapshot.heapLimitBytes)} MiB)\nrss=${toMiB(snapshot.rssBytes)} MiB\nexternal=${toMiB(snapshot.externalBytes)} MiB\narrayBuffers=${toMiB(snapshot.arrayBuffersBytes)} MiB`,
          inline: true,
        },
        {
          name: "Host",
          value: `livre=${toMiB(freemem())}/${toMiB(totalmem())} MiB\nload=${loadavg()
            .map((value) => value.toFixed(2))
            .join(" / ")}`,
          inline: true,
        },
        { name: "Filas", value: queueCounts, inline: false },
      ],
    });
  }

  private async readQueueCounts(): Promise<string> {
    const role = resolveWorkerRole(process.env.WORKER_ROLE);
    const realtimeQueues = [
      [
        SYNC_QUEUES.WEBHOOK_MERCADO_LIVRE_INGEST,
        this.mercadoLivreWebhookQueue,
      ] as const,
      [SYNC_QUEUES.WEBHOOK_SHOPEE_INGEST, this.shopeeWebhookQueue] as const,
    ];
    const heavyQueues = [
      [SYNC_QUEUES.WEBHOOK_INGEST, this.webhookQueue] as const,
      [
        SYNC_QUEUES.WEBHOOK_PROMOTIONS_INGEST,
        this.promotionsWebhookQueue,
      ] as const,
      [SYNC_QUEUES.PROMOTIONS_RECONCILE, this.promotionsQueue] as const,
    ];
    const queues =
      role === "realtime"
        ? realtimeQueues
        : role === "heavy"
          ? heavyQueues
          : [...realtimeQueues, ...heavyQueues];
    const results = await Promise.allSettled(
      queues.map(([, queue]) =>
        queue
          ? queue.getJobCounts("active", "waiting", "delayed", "failed")
          : Promise.reject(new Error("queue unavailable")),
      ),
    );
    return queues
      .map(([name], index) => formatQueueResult(name, results[index]))
      .join("\n");
  }

  private async acquireAlertCooldown(
    cooldownSeconds: number,
  ): Promise<boolean> {
    try {
      return await this.cacheService.setIfAbsentRaw(
        `${ALERT_DEDUPE_KEY}:${resolveWorkerRole(process.env.WORKER_ROLE)}`,
        `${process.pid}:${Date.now()}`,
        cooldownSeconds,
      );
    } catch (error) {
      this.logger.warn(
        `Cooldown distribuído do monitor de heap indisponível: ${String(error)}`,
      );
      return true;
    }
  }
}

function readMemorySnapshot(): MemorySnapshot {
  const memory = process.memoryUsage();
  const heapLimitBytes = getHeapStatistics().heap_size_limit;
  return {
    heapPercent: (memory.heapUsed / heapLimitBytes) * 100,
    heapUsedBytes: memory.heapUsed,
    heapLimitBytes,
    rssBytes: memory.rss,
    externalBytes: memory.external,
    arrayBuffersBytes: memory.arrayBuffers,
  };
}

function formatQueueCounts(
  name: string,
  counts: Record<string, number>,
): string {
  return `${name}: active=${counts.active ?? 0}, waiting=${counts.waiting ?? 0}, delayed=${counts.delayed ?? 0}, failed=${counts.failed ?? 0}`;
}

function formatQueueResult(
  name: string,
  result: PromiseSettledResult<Record<string, number>> | undefined,
): string {
  return result?.status === "fulfilled"
    ? formatQueueCounts(name, result.value)
    : `${name}: indisponível`;
}

function toMiB(bytes: number): string {
  return (bytes / 1024 / 1024).toFixed(0);
}

function readBooleanEnv(name: string, fallback: boolean): boolean {
  const value = process.env[name]?.trim().toLowerCase();
  if (value === "true") return true;
  if (value === "false") return false;
  return fallback;
}

function readPositiveIntegerEnv(name: string, fallback: number): number {
  const value = Number.parseInt(process.env[name]?.trim() ?? "", 10);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

function readPercentEnv(name: string, fallback: number): number {
  const value = Number.parseFloat(process.env[name]?.trim() ?? "");
  return Number.isFinite(value) && value > 0 && value <= 100 ? value : fallback;
}
