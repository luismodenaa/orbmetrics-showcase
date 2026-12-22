import { Module } from "@nestjs/common";
import { SupportModule as SupportCoreModule, StorageModule } from "@orbmetrics/core";
import { SupportController } from "./support.controller";
import { LocalStorageController } from "./local-storage.controller";

@Module({
  imports: [SupportCoreModule, StorageModule],
  controllers: [SupportController, LocalStorageController],
})
export class SupportModule {}
