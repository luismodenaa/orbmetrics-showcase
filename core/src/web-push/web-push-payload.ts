import type { Prisma } from "@prisma/client";
import type {
  DispatchNotification,
  WebPushNotificationPayload,
} from "./web-push.types";

const DEFAULT_ACTION_URL = "/dashboard";

export function normalizeWebPushActionUrl(value: unknown): string {
  if (typeof value !== "string") return DEFAULT_ACTION_URL;
  const path = value.trim();
  if (!path.startsWith("/") || path.startsWith("//")) {
    return DEFAULT_ACTION_URL;
  }

  try {
    const parsed = new URL(path, "https://orbmetrics.invalid");
    if (parsed.origin !== "https://orbmetrics.invalid") {
      return DEFAULT_ACTION_URL;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return DEFAULT_ACTION_URL;
  }
}

export function buildWebPushPayload(
  notification: DispatchNotification,
): WebPushNotificationPayload {
  const data =
    notification.data &&
    typeof notification.data === "object" &&
    !Array.isArray(notification.data)
      ? (notification.data as Prisma.JsonObject)
      : {};
  const actionUrl = resolveActionUrl(notification.type, data.actionUrl);

  const content = resolvePushSafeContent(notification);
  return {
    web_push: 8030,
    notification: {
      title: content.title,
      body: content.body,
      navigate: actionUrl,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      app_badge: 1,
      lang: "pt-BR",
      dir: "ltr",
      tag: `orbmetrics-${notification.id}`,
      renotify: false,
      data: {
        notificationId: notification.id,
        actionUrl,
      },
    },
  };
}

function resolveActionUrl(type: string, candidate: unknown): string {
  if (candidate) return normalizeWebPushActionUrl(candidate);
  if (type === "MARKETPLACE_DISCONNECTED") return "/dashboard/marketplaces";
  if (type === "MARKETPLACE_ACTION_REQUIRED") return "/dashboard/marketplaces";
  if (type === "SUPPORT_TICKET_REPLY") return "/dashboard/suporte";
  if (type === "SUPPORT_TICKET_RESOLVED") return "/dashboard/suporte";
  return DEFAULT_ACTION_URL;
}

function resolvePushSafeContent(notification: DispatchNotification): {
  title: string;
  body: string;
} {
  if (notification.type === "SUPPORT_TICKET_REPLY") {
    return {
      title: "Nova resposta do suporte",
      body: "A equipe da OrbMetrics respondeu ao seu ticket. Toque para visualizar.",
    };
  }
  if (notification.type === "SUPPORT_TICKET_RESOLVED") {
    return {
      title: "Atualização no seu ticket",
      body: "Seu ticket de suporte foi finalizado. Toque para visualizar.",
    };
  }

  return {
    title: notification.title.slice(0, 80),
    body: notification.body.slice(0, 240),
  };
}
