import { Module } from "@nestjs/common";
import { OperationalSyncFailureRepository } from "./operational-sync-failure.repository";
import { OperationalSyncFailureService } from "./operational-sync-failure.service";

@Module({
  providers: [OperationalSyncFailureRepository, OperationalSyncFailureService],
  exports: [OperationalSyncFailureRepository, OperationalSyncFailureService],
})
export class OperationalSyncFailuresModule {}
