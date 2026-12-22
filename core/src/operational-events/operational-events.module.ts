import { Module } from "@nestjs/common";
import { CacheModule } from "../cache/cache.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { SyncEventsModule } from "../sync-events/sync-events.module";
import { UsersModule } from "../users/users.module";
import { OperationalEventsService } from "./operational-events.service";

@Module({
  imports: [CacheModule, NotificationsModule, SyncEventsModule, UsersModule],
  providers: [OperationalEventsService],
  exports: [OperationalEventsService],
})
export class OperationalEventsModule {}
