import { Module } from "@nestjs/common";
import { NotificationsModule } from "../notifications/notifications.module";
import { AdminWebPushService } from "./admin-web-push.service";
import { ADMIN_WEB_PUSH_SERVICE } from "./interfaces/i-admin-web-push.service";
import { WebPushRepository } from "./web-push.repository";
import { WebPushService } from "./web-push.service";

@Module({
  imports: [NotificationsModule],
  providers: [
    WebPushRepository,
    WebPushService,
    {
      provide: ADMIN_WEB_PUSH_SERVICE,
      useClass: AdminWebPushService,
    },
  ],
  exports: [
    WebPushRepository,
    WebPushService,
    ADMIN_WEB_PUSH_SERVICE,
  ],
})
export class WebPushModule {}
