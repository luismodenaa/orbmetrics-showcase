import { Module } from "@nestjs/common";
import { SyncEventRepository } from "./sync-event.repository";
import { SyncEventService } from "./sync-event.service";

@Module({
  providers: [SyncEventRepository, SyncEventService],
  exports: [SyncEventRepository, SyncEventService],
})
export class SyncEventsModule {}
