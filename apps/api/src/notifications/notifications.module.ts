import { Module } from "@nestjs/common";
import {
  NotificationsModule as NotificationsCoreModule,
  PresenceModule,
  WebPushModule,
} from "@orbmetrics/core";
import { NotificationController } from "./notification.controller";
import { WebPushController } from "./web-push.controller";

@Module({
  imports: [NotificationsCoreModule, PresenceModule, WebPushModule],
  controllers: [NotificationController, WebPushController],
  exports: [NotificationsCoreModule],
})
export class NotificationsModule {}
