import type {
  Notification,
  PwaInstallation,
  WebPushDelivery,
  WebPushDispatch,
  WebPushSubscription,
} from "@prisma/client";
import type {
  AdminWebPushUsersPage,
  WebPushInstallationInput,
  WebPushSubscriptionInput,
} from "../web-push.types";

export type WebPushDispatchWithNotification = WebPushDispatch & {
  notification: Notification;
};

export interface IWebPushRepository {
  upsertInstallation(
    userId: string,
    installationIdHash: string,
    input: WebPushInstallationInput,
  ): Promise<PwaInstallation>;
  upsertSubscription(
    userId: string,
    installationIdHash: string,
    endpointHash: string,
    input: WebPushSubscriptionInput,
    vapidKeyId: string,
  ): Promise<WebPushSubscription>;
  revokeInstallationSubscription(
    userId: string,
    installationIdHash: string,
  ): Promise<number>;
  getStatus(
    userId: string,
    installationIdHash?: string,
  ): Promise<{
    installation: PwaInstallation | null;
    activeSubscriptions: number;
  }>;
  listAdminUsers(input: {
    search?: string;
    pushEligible?: boolean;
    pwaDetected?: boolean;
    page: number;
    pageSize: number;
  }): Promise<AdminWebPushUsersPage>;
  findExistingUserIds(userIds: string[]): Promise<string[]>;
  countPushEligibleUsers(userIds: string[]): Promise<number>;
  hasActiveSubscription(userId: string): Promise<boolean>;
  findDispatchById(id: string): Promise<WebPushDispatchWithNotification | null>;
  claimDispatch(id: string, staleBefore: Date): Promise<boolean>;
  findActiveSubscriptions(userId: string): Promise<WebPushSubscription[]>;
  ensureDelivery(
    dispatchId: string,
    subscription: WebPushSubscription,
  ): Promise<WebPushDelivery>;
  markDeliverySent(deliveryId: string, statusCode: number): Promise<void>;
  markDeliveryGone(deliveryId: string, statusCode: number): Promise<void>;
  markDeliveryFailed(
    deliveryId: string,
    errorCode: string,
    statusCode?: number,
  ): Promise<void>;
  revokeSubscription(subscriptionId: string, expired?: boolean): Promise<void>;
  completeDispatch(dispatchId: string, skipped: boolean): Promise<void>;
  rescheduleDispatch(
    dispatchId: string,
    errorCode: string,
    nextAttemptAt: Date,
  ): Promise<void>;
  failDispatch(dispatchId: string, errorCode: string): Promise<void>;
  findRecoverableDispatchIds(
    now: Date,
    staleBefore: Date,
    limit: number,
  ): Promise<string[]>;
  purgeExpired(before: Date, limit: number): Promise<number>;
  purgeInactiveSubscriptions(before: Date, limit: number): Promise<number>;
  purgeStaleInstallations(before: Date, limit: number): Promise<number>;
}
