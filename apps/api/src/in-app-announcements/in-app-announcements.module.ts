import { Module } from "@nestjs/common";
import { InAppAnnouncementsModule as InAppAnnouncementsCoreModule } from "@orbmetrics/core";
import { InAppAnnouncementController } from "./in-app-announcement.controller";

@Module({
  imports: [InAppAnnouncementsCoreModule],
  controllers: [InAppAnnouncementController],
})
export class InAppAnnouncementsModule {}
