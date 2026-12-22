"use client";

import { formatDistanceToNow, isValid } from "date-fns";
import { ptBR } from "date-fns/locale";
import { AlertCircle, ArrowRight, Megaphone } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import type { Notification } from "@/lib/types/notification";

interface NotificationItemProps {
  notification: Notification;
  onRead: (id: string) => void;
}

export function NotificationItem({ notification, onRead }: NotificationItemProps) {
  const parsed = new Date(notification.createdAt);
  const timeAgo = isValid(parsed)
    ? formatDistanceToNow(parsed, { addSuffix: true, locale: ptBR })
    : "—";

  const isPromotionNotification = notification.type.startsWith("PROMOTION_");
  const isPromotionProcessingNotification = notification.type.startsWith(
    "PROMOTION_PROCESSING_",
  );
  const isMarketplaceActionRequired =
    notification.type === "MARKETPLACE_ACTION_REQUIRED";
  const isAdminAnnouncement = notification.type === "ADMIN_ANNOUNCEMENT";
  const actionUrl = safeInternalPath(notification.data?.actionUrl);

  const content = (
    <div className="flex gap-3 items-start w-full text-left">
      {/* Icon for promotion invites */}
      {isPromotionNotification || isMarketplaceActionRequired || isAdminAnnouncement ? (
        <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-primary/10">
          {isPromotionNotification || isAdminAnnouncement ? (
            <Megaphone className="h-3.5 w-3.5 text-primary" />
          ) : (
            <AlertCircle className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
          )}
        </span>
      ) : (
        /* Unread dot for regular notifications */
        <span
          aria-hidden="true"
          className={cn(
            "mt-1.5 w-2 h-2 rounded-full shrink-0",
            notification.read ? "bg-transparent" : "bg-primary",
          )}
        />
      )}

      <div className="flex-1 min-w-0">
        <p
          className={cn(
            "text-sm leading-snug",
            notification.read
              ? "text-muted-foreground font-normal"
              : "text-foreground font-medium",
          )}
        >
          {notification.title}
        </p>
        <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">
          {notification.body}
        </p>

        <div className="flex items-center justify-between mt-1.5 gap-2">
          <p className="text-[11px] text-muted-foreground/60">{timeAgo}</p>
          {actionUrl && (
            <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-primary">
              {isPromotionNotification
                ? isPromotionProcessingNotification
                  ? "Ver processamento"
                  : "Ver promoção"
                : isAdminAnnouncement
                  ? "Abrir"
                  : "Ver detalhes"}
              <ArrowRight className="h-3 w-3" />
            </span>
          )}
        </div>
      </div>
    </div>
  );

  if (actionUrl) {
    return (
      <Link
        href={actionUrl}
        onClick={() => onRead(notification.id)}
        aria-label={`${notification.title}${!notification.read ? " — não lida" : ""}`}
        className={cn(
          "block px-4 py-3 transition-colors hover:bg-muted/50",
          !notification.read && "bg-primary/5",
        )}
      >
        {content}
      </Link>
    );
  }

  return (
    <button
      aria-label={`${notification.title}${!notification.read ? " — não lida" : ""}`}
      onClick={() => onRead(notification.id)}
      className={cn(
        "w-full text-left px-4 py-3 flex gap-3 items-start transition-colors hover:bg-muted/50",
        !notification.read && "bg-primary/5",
      )}
    >
      {content}
    </button>
  );
}

function safeInternalPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const path = value.trim();
  if (!path.startsWith("/") || path.startsWith("//")) return null;
  try {
    const parsed = new URL(path, window.location.origin);
    return parsed.origin === window.location.origin
      ? `${parsed.pathname}${parsed.search}${parsed.hash}`
      : null;
  } catch {
    return null;
  }
}
