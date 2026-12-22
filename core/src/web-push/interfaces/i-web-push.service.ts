import type {
  WebPushInstallationInput,
  WebPushPublicConfig,
  WebPushStatus,
  WebPushSubscriptionInput,
} from "../web-push.types";

export interface IWebPushService {
  getPublicConfig(): WebPushPublicConfig;
  recordInstallation(
    userId: string,
    input: WebPushInstallationInput,
  ): Promise<WebPushStatus>;
  subscribe(
    userId: string,
    input: WebPushSubscriptionInput,
  ): Promise<WebPushStatus>;
  unsubscribe(userId: string, installationId: string): Promise<void>;
  getStatus(userId: string, installationId?: string): Promise<WebPushStatus>;
}
