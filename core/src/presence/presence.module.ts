import { Module } from "@nestjs/common";
import { CacheModule } from "../cache/cache.module";
import { PresenceService } from "./presence.service";

@Module({
  imports: [CacheModule],
  providers: [PresenceService],
  exports: [PresenceService],
})
export class PresenceModule {}
