import { Body, Controller, Get, Param, Post, Request, UseGuards } from "@nestjs/common";
import { InAppAnnouncementService } from "@orbmetrics/core";
import { JwtAuthGuard } from "../auth/auth.guard";
import { InAppAnnouncementInteractionDto } from "./dto/in-app-announcement-interaction.dto";

@Controller("in-app-announcements")
@UseGuards(JwtAuthGuard)
export class InAppAnnouncementController {
  constructor(private readonly service: InAppAnnouncementService) {}

  @Get("next")
  getNext(@Request() request: { user: { id: string } }) {
    return this.service.getNextForUser(request.user.id);
  }

  @Post(":id/interactions")
  async recordInteraction(
    @Request() request: { user: { id: string } },
    @Param("id") id: string,
    @Body() dto: InAppAnnouncementInteractionDto,
  ) {
    await this.service.recordInteraction(id, request.user.id, dto.interaction);
    return { ok: true };
  }
}
