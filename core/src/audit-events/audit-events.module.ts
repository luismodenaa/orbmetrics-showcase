import { Module } from "@nestjs/common";
import { BullModule } from "@nestjs/bullmq";
import { AuditEventRepository } from "./audit-event.repository";
import { AuditEventService } from "./audit-event.service";
import { AuditEventDispatcherService } from "./audit-event-dispatcher.service";
import { SYNC_QUEUES } from "../sync/sync-queue-names";

@Module({
  imports: [BullModule.registerQueue({ name: SYNC_QUEUES.ADMIN_AUDIT })],
  providers: [
    AuditEventRepository,
    AuditEventService,
    AuditEventDispatcherService,
  ],
  exports: [
    AuditEventRepository,
    AuditEventService,
    AuditEventDispatcherService,
  ],
})
export class AuditEventsModule {}
