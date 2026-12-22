import { Processor } from "@nestjs/bullmq";
import { Job } from "bullmq";
import * as webPush from "web-push";
import {
  buildWebPushPayload,
  SYNC_QUEUES,
  WebPushRepository,
  WorkerJobExecutionService,
} from "@orbmetrics/core";
import { WebPushDeliveryStatus } from "@prisma/client";
import type { WebPushDispatchJobData } from "../sync-job.types";
import { SYNC_QUEUE_BACKOFF_MS } from "../sync-timing.config";
import { classifyWebPushSendError } from "../web-push-error-classifier";
import { BaseSyncProcessor } from "./base-sync.processor";
import {
  WebPushProviderError,
  WebPushTransientError,
} from "../web-push-transient.error";

type VapidKey = {
  id: string;
  publicKey: string;
  privateKey: string;
};

const WEB_PUSH_REQUEST_TIMEOUT_MS = 10_000;

@Processor(SYNC_QUEUES.WEB_PUSH_DISPATCH, { concurrency: 5 })
export class WebPushProcessor extends BaseSyncProcessor<WebPushDispatchJobData> {
  constructor(
    private readonly repository: WebPushRepository,
    workerJobExecutionService: WorkerJobExecutionService,
  ) {
    super(WebPushProcessor.name, workerJobExecutionService);
  }

  async process(job: Job<WebPushDispatchJobData>): Promise<void> {
    const dispatch = await this.repository.findDispatchById(job.data.dispatchId);
    if (!dispatch) return;
    if (dispatch.expiresAt <= new Date()) {
      await this.repository.failDispatch(dispatch.id, "dispatch_expired");
      return;
    }

    const claimed = await this.repository.claimDispatch(
      dispatch.id,
      new Date(Date.now() - 10 * 60_000),
    );
    if (!claimed) return;
    if (process.env.WEB_PUSH_ENABLED !== "true") {
      await this.repository.rescheduleDispatch(
        dispatch.id,
        "web_push_disabled",
        new Date(Date.now() + SYNC_QUEUE_BACKOFF_MS.webPush),
      );
      throw new WebPushTransientError();
    }

    const subscriptions = await this.repository.findActiveSubscriptions(
      dispatch.notification.userId,
    );
    if (subscriptions.length === 0) {
      await this.repository.completeDispatch(dispatch.id, true);
      return;
    }

    const payload = JSON.stringify(buildWebPushPayload(dispatch.notification));
    let terminalFailures = 0;

    for (const subscription of subscriptions) {
      const delivery = await this.repository.ensureDelivery(
        dispatch.id,
        subscription,
      );
      if (
        delivery.status === WebPushDeliveryStatus.SENT ||
        delivery.status === WebPushDeliveryStatus.GONE
      ) {
        continue;
      }

      const vapidKey = this.resolveVapidKey(subscription.vapidKeyId);
      if (!vapidKey) {
        await this.repository.markDeliveryFailed(
          delivery.id,
          "vapid_key_missing",
        );
        await this.repository.rescheduleDispatch(
          dispatch.id,
          "vapid_key_missing",
          new Date(Date.now() + SYNC_QUEUE_BACKOFF_MS.webPush),
        );
        throw new Error(
          `Chave VAPID indisponível para keyId=${subscription.vapidKeyId}`,
        );
      }

      let providerStatusCode: number;
      try {
        const response = await webPush.sendNotification(
          {
            endpoint: subscription.endpoint,
            expirationTime: subscription.expirationTime?.getTime() ?? null,
            keys: {
              p256dh: subscription.p256dh,
              auth: subscription.auth,
            },
          },
          payload,
          {
            TTL: 24 * 60 * 60,
            urgency: "normal",
            vapidDetails: {
              subject:
                process.env.WEB_PUSH_VAPID_SUBJECT?.trim() ||
                "mailto:contato@orbmetrics.example",
              publicKey: vapidKey.publicKey,
              privateKey: vapidKey.privateKey,
            },
            timeout: WEB_PUSH_REQUEST_TIMEOUT_MS,
          },
        );
        providerStatusCode = response.statusCode;
      } catch (error) {
        const failure = classifyWebPushSendError(error);
        const statusCode = failure.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          await this.repository.markDeliveryGone(delivery.id, statusCode);
          await this.repository.revokeSubscription(subscription.id, true);
          continue;
        }
        if (statusCode === 400 || statusCode === 413) {
          await this.repository.markDeliveryFailed(
            delivery.id,
            failure.errorCode,
            statusCode,
          );
          terminalFailures += 1;
          continue;
        }

        await this.repository.markDeliveryFailed(
          delivery.id,
          failure.errorCode,
          statusCode,
        );
        await this.repository.rescheduleDispatch(
          dispatch.id,
          failure.errorCode,
          new Date(Date.now() + SYNC_QUEUE_BACKOFF_MS.webPush),
        );
        if (failure.transient) {
          throw new WebPushTransientError(
            statusCode,
            failure.errorCode,
            error,
          );
        }
        throw new WebPushProviderError(
          failure.errorCode,
          statusCode,
          error,
        );
      }

      // Falhas de persistência não são falhas do push service e devem manter
      // o erro original para observabilidade e retry do BullMQ.
      await this.repository.markDeliverySent(delivery.id, providerStatusCode);
    }

    if (terminalFailures > 0) {
      await this.repository.failDispatch(
        dispatch.id,
        "terminal_delivery_failure",
      );
      return;
    }
    await this.repository.completeDispatch(dispatch.id, false);
  }

  private resolveVapidKey(keyId: string): VapidKey | null {
    const current: VapidKey = {
      id: process.env.WEB_PUSH_VAPID_KEY_ID?.trim() ?? "",
      publicKey: process.env.WEB_PUSH_VAPID_PUBLIC_KEY?.trim() ?? "",
      privateKey: process.env.WEB_PUSH_VAPID_PRIVATE_KEY?.trim() ?? "",
    };
    if (
      current.id === keyId &&
      current.publicKey.length > 0 &&
      current.privateKey.length > 0
    ) {
      return current;
    }

    try {
      const previous = JSON.parse(
        process.env.WEB_PUSH_VAPID_PREVIOUS_KEYS_JSON ?? "[]",
      ) as VapidKey[];
      return (
        previous.find(
          (key) =>
            key.id === keyId &&
            typeof key.publicKey === "string" &&
            key.publicKey.length > 0 &&
            typeof key.privateKey === "string" &&
            key.privateKey.length > 0,
        ) ?? null
      );
    } catch {
      return null;
    }
  }
}
