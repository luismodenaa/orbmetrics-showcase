import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { InAppAnnouncementRepository } from "./in-app-announcement.repository";
import { InAppAnnouncementService } from "./in-app-announcement.service";

@Module({
  imports: [PrismaModule],
  providers: [InAppAnnouncementRepository, InAppAnnouncementService],
  exports: [InAppAnnouncementRepository, InAppAnnouncementService],
})
export class InAppAnnouncementsModule {}
