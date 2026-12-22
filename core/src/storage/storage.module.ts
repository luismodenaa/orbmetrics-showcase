import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { StorageService } from "./storage.service";
import { STORAGE_SERVICE } from "./interfaces/i-storage.service";

@Module({
  imports: [ConfigModule],
  providers: [{ provide: STORAGE_SERVICE, useClass: StorageService }],
  exports: [STORAGE_SERVICE],
})
export class StorageModule {}
