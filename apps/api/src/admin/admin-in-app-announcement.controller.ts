import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Request,
  UseGuards,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { InAppAnnouncementService } from "@orbmetrics/core";
import { AdminGuard } from "./admin.guard";
import {
  AdminInAppAnnouncementContentDto,
  AdminInAppAnnouncementPreviewDto,
  AdminInAppAnnouncementStatusDto,
} from "./dto/admin-in-app-announcement.dto";

@Controller("admin/in-app-announcements")
@UseGuards(AuthGuard("jwt"), AdminGuard)
export class AdminInAppAnnouncementController {
  constructor(private readonly service: InAppAnnouncementService) {}

  @Get()
  list() {
    return this.service.listForAdmin();
  }

  @Post()
  create(
    @Request() request: { user: { id: string } },
    @Body() dto: AdminInAppAnnouncementContentDto,
  ) {
    return this.service.create(request.user.id, dto);
  }

  @Patch(":id")
  update(
    @Param("id") id: string,
    @Body() dto: AdminInAppAnnouncementContentDto,
  ) {
    return this.service.update(id, dto);
  }

  @Post(":id/status")
  changeStatus(
    @Param("id") id: string,
    @Body() dto: AdminInAppAnnouncementStatusDto,
  ) {
    return this.service.changeStatus(id, dto.status);
  }

  @Post("preview")
  preview(@Body() dto: AdminInAppAnnouncementPreviewDto) {
    return { bodyHtml: this.service.sanitizePreview(dto.bodyHtml) };
  }
}
