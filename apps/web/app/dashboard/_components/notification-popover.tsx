"use client";

import { useEffect, useRef } from "react";
import { Popover } from "@base-ui/react/popover";
import { useNotificationStore } from "@/store/notification.store";
import { NotificationItem } from "./notification-item";

export function NotificationPopover() {
  const isOpen = useNotificationStore((s) => s.isOpen);
  const notifications = useNotificationStore((s) => s.notifications);
  const markAsRead = useNotificationStore((s) => s.markAsRead);
  const markAllAsRead = useNotificationStore((s) => s.markAllAsRead);

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Auto mark-all-as-read 2s after opening
  useEffect(() => {
    if (!isOpen) {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      return;
    }
    debounceRef.current = setTimeout(() => {
      if (useNotificationStore.getState().unreadCount === 0) return;
      markAllAsRead();
      void fetch("/api/notifications/read-all", { method: "PATCH" });
    }, 2000);

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [isOpen, markAllAsRead]);

  function handleMarkAllNow() {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    markAllAsRead();
    void fetch("/api/notifications/read-all", { method: "PATCH" });
  }

  function handleRead(id: string) {
    markAsRead(id);
    void fetch(`/api/notifications/${id}/read`, { method: "PATCH" });
  }

  return (
    <Popover.Portal>
      <Popover.Positioner
        side="right"
        align="start"
        sideOffset={8}
        className="z-60"
      >
        <Popover.Popup className="z-60 w-80 rounded-lg border border-border bg-card shadow-lg outline-none">
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-border">
            <span className="text-sm font-semibold">Notificações</span>
            <button
              onClick={handleMarkAllNow}
              className="text-xs text-primary hover:underline"
            >
              Marcar todas como lidas
            </button>
          </div>

          {/* List */}
          <div className="max-h-96 overflow-y-auto divide-y divide-border">
            {notifications.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-8">
                Nenhuma notificação ainda
              </p>
            ) : (
              notifications.map((n) => (
                <NotificationItem
                  key={n.id}
                  notification={n}
                  onRead={handleRead}
                />
              ))
            )}
          </div>
        </Popover.Popup>
      </Popover.Positioner>
    </Popover.Portal>
  );
}
