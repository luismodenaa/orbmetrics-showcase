"use strict";

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  if (!event.data) return;
  event.waitUntil(
    Promise.resolve().then(() => {
      let payload;
      try {
        payload = event.data.json();
      } catch {
        return;
      }
      const notification = payload.notification ?? payload;
      if (!notification || typeof notification.title !== "string") return;
      const actionUrl =
        notification.data?.actionUrl ?? notification.navigate ?? "/dashboard";
      return self.registration.showNotification(notification.title, {
        body: notification.body,
        icon: notification.icon ?? "/icons/icon-192.png",
        badge: notification.badge ?? "/icons/icon-192.png",
        tag: notification.tag,
        renotify: notification.renotify === true,
        lang: notification.lang ?? "pt-BR",
        dir: notification.dir ?? "ltr",
        data: {
          notificationId: notification.data?.notificationId,
          actionUrl,
        },
      });
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    Promise.resolve().then(async () => {
      const target = resolveSameOriginUrl(event.notification.data?.actionUrl);
      const windows = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      for (const client of windows) {
        if ("focus" in client) {
          await client.focus();
          if ("navigate" in client) await client.navigate(target);
          return;
        }
      }
      await self.clients.openWindow(target);
    }),
  );
});

function resolveSameOriginUrl(value) {
  try {
    if (
      typeof value !== "string" ||
      !value.startsWith("/") ||
      value.startsWith("//")
    ) {
      return `${self.location.origin}/dashboard`;
    }
    const url = new URL(
      value,
      self.location.origin,
    );
    return url.origin === self.location.origin
      ? url.href
      : `${self.location.origin}/dashboard`;
  } catch {
    return `${self.location.origin}/dashboard`;
  }
}
