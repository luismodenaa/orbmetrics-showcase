"use client";

import { useEffect } from "react";
import { Bell } from "lucide-react";
import { Popover } from "@base-ui/react/popover";
import { useNotificationStore } from "@/store/notification.store";
import { useNotificationStream } from "@/app/dashboard/_hooks/use-notification-stream";
import { NotificationPopover } from "./notification-popover";
import type { Notification } from "@/lib/types/notification";

export function NotificationBell() {
  useNotificationStream();

  const unreadCount = useNotificationStore((s) => s.unreadCount);
  const isOpen = useNotificationStore((s) => s.isOpen);
  const setOpen = useNotificationStore((s) => s.setOpen);
  const setInitialData = useNotificationStore((s) => s.setInitialData);

  useEffect(() => {
    if (useNotificationStore.getState().initialDataLoaded) return;

    Promise.all([
      fetch("/api/notifications?limit=20").then((r) =>
        r.ok ? (r.json() as Promise<Notification[]>) : [],
      ),
      fetch("/api/notifications/unread-count").then((r) =>
        r.ok ? (r.json() as Promise<{ count: number }>) : { count: 0 },
      ),
    ])
      .then(([notifications, { count }]) => {
        setInitialData(notifications, count);
      })
      .catch(() => {});
  }, [setInitialData]);

  const badgeLabel = unreadCount > 99 ? "99+" : String(unreadCount);

  return (
    <Popover.Root open={isOpen} onOpenChange={setOpen}>
      <Popover.Trigger
        aria-label="Notificações"
        className="relative flex size-11 cursor-pointer items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 flex items-center justify-center min-w-4 h-4 px-0.5 rounded-full bg-destructive text-[10px] font-bold text-destructive-foreground leading-none">
            {badgeLabel}
          </span>
        )}
      </Popover.Trigger>

      <NotificationPopover />
    </Popover.Root>
  );
}
