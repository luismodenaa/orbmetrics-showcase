"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { toast } from "sonner";
import { useNotificationStore } from "@/store/notification.store";
import type { Notification } from "@/lib/types/notification";

export function useNotificationStream() {
  const pathname = usePathname();
  const addNotification = useNotificationStore((s) => s.addNotification);

  useEffect(() => {
    const params = new URLSearchParams({ path: pathname });
    const es = new EventSource(`/api/notifications/stream?${params}`);

    es.onmessage = (e) => {
      if (!e.data) return; // heartbeat — empty string, skip
      try {
        const notification = JSON.parse(e.data) as Notification;
        addNotification(notification);
        window.dispatchEvent(
          new CustomEvent("orbmetrics:notification", { detail: notification }),
        );
        toast(notification.title, { description: notification.body });
      } catch {
        // malformed event — ignore silently
      }
    };

    es.onerror = () => {
      // EventSource reconnects automatically — no manual logic needed
    };

    return () => es.close();
  }, [addNotification, pathname]);
}
