import { Module } from "@nestjs/common";
import { BullModule } from "@nestjs/bullmq";
import { PrismaModule } from "../prisma/prisma.module";
import { SYNC_QUEUES } from "../sync/sync-queue-names";
import { AdminBroadcastService } from "./admin-broadcast.service";

@Module({
  imports: [
    PrismaModule,
    BullModule.registerQueue({ name: SYNC_QUEUES.ADMIN_BROADCAST }),
  ],
  providers: [AdminBroadcastService],
  exports: [AdminBroadcastService],
})
export class AdminBroadcastModule {}
