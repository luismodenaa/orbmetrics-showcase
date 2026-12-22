import type {
  Notification,
  NotificationType,
  PwaDisplayMode,
  PwaPlatform,
  WebPushPermission,
} from "@prisma/client";

export const WEB_PUSH_DISPATCH_REQUEST_CHANNEL =
  "orbmetrics:web-push:dispatch-requested";

export const AUTOMATIC_WEB_PUSH_TYPES = new Set<NotificationType>([
  "SYNC_COMPLETED",
  "MARKETPLACE_DISCONNECTED",
  "MARKETPLACE_ACTION_REQUIRED",
  "SUPPORT_TICKET_REPLY",
  "SUPPORT_TICKET_RESOLVED",
  "SALE_CONFIRMED",
  "SALES_DIGEST_MORNING",
  "SALES_DIGEST_EVENING",
]);

export const MANUAL_WEB_PUSH_TYPE: NotificationType = "ADMIN_ANNOUNCEMENT";

export function shouldCreateWebPushDispatch(type: NotificationType): boolean {
  return (
    AUTOMATIC_WEB_PUSH_TYPES.has(type) ||
    type === MANUAL_WEB_PUSH_TYPE
  );
}

export type WebPushInstallationInput = {
  installationId: string;
  displayMode: PwaDisplayMode;
  platform: PwaPlatform;
  pushPermission: WebPushPermission;
};

export type WebPushSubscriptionInput = WebPushInstallationInput & {
  endpoint: string;
  expirationTime?: number | null;
  keys: {
    p256dh: string;
    auth: string;
  };
};

export type WebPushPublicConfig = {
  enabled: boolean;
  publicKey: string | null;
  keyId: string | null;
};

export type WebPushStatus = {
  enabled: boolean;
  supportedByServer: boolean;
  displayMode: PwaDisplayMode | null;
  platform: PwaPlatform | null;
  permission: WebPushPermission | null;
  activeSubscription: boolean;
  lastSeenAt: Date | null;
};

export type AdminWebPushUser = {
  id: string;
  name: string;
  email: string;
  isMember: boolean;
  pwaDetected: boolean;
  lastDisplayMode: PwaDisplayMode | null;
  platform: PwaPlatform | null;
  pushPermission: WebPushPermission | null;
  pushEligible: boolean;
  activeSubscriptions: number;
  lastSeenAt: Date | null;
};

export type AdminWebPushUsersPage = {
  users: AdminWebPushUser[];
  total: number;
  page: number;
  pageSize: number;
  summary: {
    pwaDetected: number;
    pushEligible: number;
  };
};

export type ManualWebPushInput = {
  requestId: string;
  userIds: string[];
  title: string;
  body: string;
  actionUrl?: string;
};

export type ManualWebPushResult = {
  requestId: string;
  requested: number;
  notificationsCreated: number;
  duplicates: number;
  pushEligible: number;
  notPushEligible: number;
};

export type WebPushNotificationPayload = {
  web_push: 8030;
  notification: {
    title: string;
    body: string;
    navigate: string;
    icon: string;
    badge: string;
    app_badge: number;
    lang: "pt-BR";
    dir: "ltr";
    tag: string;
    renotify: boolean;
    data: {
      notificationId: string;
      actionUrl: string;
    };
  };
};

export type DispatchNotification = Pick<
  Notification,
  "id" | "type" | "title" | "body" | "data"
>;
