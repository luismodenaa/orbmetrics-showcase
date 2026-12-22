import { Module } from "@nestjs/common";
import { WaitlistController } from "./waitlist.controller";
import { WaitlistService } from "./waitlist.service";
import { WaitlistRepository } from "./waitlist.repository";
import { PrismaModule } from "@orbmetrics/core";

@Module({
  imports: [PrismaModule],
  controllers: [WaitlistController],
  providers: [WaitlistService, WaitlistRepository],
})
export class WaitlistModule {}
