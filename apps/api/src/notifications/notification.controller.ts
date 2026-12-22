import {
  Controller,
  Get,
  Patch,
  Param,
  Query,
  Request,
  UseGuards,
  Sse,
  MessageEvent,
} from "@nestjs/common";
import { SkipThrottle } from "@nestjs/throttler";
import { randomUUID } from "crypto";
import { Observable } from "rxjs";
import { finalize, tap } from "rxjs/operators";
import { JwtAuthGuard } from "../auth/auth.guard";
import { NotificationService, PresenceService } from "@orbmetrics/core";
import type { Notification } from "@prisma/client";

@Controller("notifications")
@UseGuards(JwtAuthGuard)
export class NotificationController {
  constructor(
    private readonly notificationService: NotificationService,
    private readonly presenceService: PresenceService,
  ) {}

  /**
   * SSE — frontend abre esta rota com EventSource e recebe notificações em tempo real.
   * O frontend usa um proxy server-side para anexar o JWT no header Authorization.
   * Funcionários recebem as notificações do dono.
   */
  @SkipThrottle({ short: true, medium: true, long: true })
  @Sse("stream")
  stream(
    @Request() req: any,
    @Query("path") path?: string,
  ): Observable<MessageEvent> {
    const userId: string = req.user.ownerId ?? req.user.id;
    if (req.user.authPurpose === "support_access") {
      return this.notificationService.createStream(userId);
    }

    const connectionId = randomUUID();

    void this.presenceService
      .connect({
        connectionId,
        userId: req.user.id,
        email: req.user.email,
        isMember: req.user.isMember ?? false,
        ownerId: req.user.ownerId ?? null,
        ownerName: req.user.ownerName ?? null,
        path,
        userAgent: req.headers["user-agent"]?.toString() ?? null,
        ip:
          req.headers["x-forwarded-for"]?.toString().split(",")[0]?.trim() ||
          req.ip ||
          null,
      })
      .catch(() => undefined);

    return this.notificationService.createStream(userId).pipe(
      tap(
        () =>
          void this.presenceService
            .touchConnection(connectionId, path)
            .catch(() => undefined),
      ),
      finalize(
        () =>
          void this.presenceService
            .disconnectConnection(connectionId)
            .catch(() => undefined),
      ),
    );
  }

  @Get()
  getAll(
    @Request() req: any,
    @Query("limit") limit?: string,
  ): Promise<Notification[]> {
    const userId: string = req.user.ownerId ?? req.user.id;
    return this.notificationService.getByUserId(
      userId,
      limit ? parseInt(limit, 10) : 20,
    );
  }

  @Get("unread-count")
  async getUnreadCount(@Request() req: any): Promise<{ count: number }> {
    const userId: string = req.user.ownerId ?? req.user.id;
    const count = await this.notificationService.countUnread(userId);
    return { count };
  }

  @Patch("read-all")
  markAllAsRead(@Request() req: any): Promise<void> {
    const userId: string = req.user.ownerId ?? req.user.id;
    return this.notificationService.markAllAsRead(userId);
  }

  @Patch(":id/read")
  markAsRead(
    @Request() req: any,
    @Param("id") id: string,
  ): Promise<Notification> {
    const userId: string = req.user.ownerId ?? req.user.id;
    return this.notificationService.markAsRead(id, userId);
  }
}
