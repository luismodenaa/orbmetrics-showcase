import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import { InjectQueue } from "@nestjs/bullmq";
import { Queue } from "bullmq";
import Redis from "ioredis";
import {
  SYNC_QUEUES,
  WEB_PUSH_DISPATCH_REQUEST_CHANNEL,
} from "@orbmetrics/core";
import type { WebPushDispatchJobData } from "../sync-job.types";

type DispatchSignal = {
  dispatchId?: unknown;
};

const DISPATCH_ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

@Injectable()
export class WebPushQueueBridgeService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(WebPushQueueBridgeService.name);
  private subscriber?: Redis;

  constructor(
    @InjectQueue(SYNC_QUEUES.WEB_PUSH_DISPATCH)
    private readonly queue: Queue<WebPushDispatchJobData>,
  ) {}

  async onModuleInit(): Promise<void> {
    this.subscriber = new Redis(
      process.env.REDIS_URL ?? "redis://localhost:6380",
      { maxRetriesPerRequest: 3, lazyConnect: false },
    );
    this.subscriber.on("error", (error) => {
      this.logger.warn(`Relay Web Push sem Redis: ${error.message}`);
    });
    this.subscriber.on("message", (_channel, raw) => {
      void this.handleSignal(raw);
    });
    try {
      await this.subscriber.subscribe(WEB_PUSH_DISPATCH_REQUEST_CHANNEL);
    } catch {
      this.logger.warn(
        "Relay Web Push não assinou o canal; o scheduler recuperará o outbox",
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.subscriber?.quit();
  }

  private async handleSignal(raw: string): Promise<void> {
    try {
      const signal = JSON.parse(raw) as DispatchSignal;
      if (
        typeof signal.dispatchId !== "string" ||
        signal.dispatchId.length > 128 ||
        !DISPATCH_ID_PATTERN.test(signal.dispatchId)
      ) {
        return;
      }
      await this.queue.add(
        "dispatch",
        { dispatchId: signal.dispatchId },
        { jobId: `web-push-${signal.dispatchId}` },
      );
    } catch (error) {
      this.logger.warn(
        `Falha ao enfileirar sinal Web Push: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}
