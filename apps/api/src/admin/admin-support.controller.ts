import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
  Request,
  UseGuards,
  Inject,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import {
  SUPPORT_SERVICE,
  type ISupportService,
  AdminReplyDto,
  UnlockChatDto,
  UpdateTicketStatusDto,
  ListTicketsAdminDto,
} from "@orbmetrics/core";
import { AdminGuard } from "./admin.guard";

@Controller("admin/support")
@UseGuards(AuthGuard("jwt"), AdminGuard)
export class AdminSupportController {
  constructor(
    @Inject(SUPPORT_SERVICE) private readonly supportService: ISupportService,
  ) {}

  @Get("stats")
  getStats() {
    return this.supportService.getStatusCounts();
  }

  @Get("tickets")
  listTickets(@Query() filters: ListTicketsAdminDto) {
    return this.supportService.listAllTickets(filters);
  }

  @Get("tickets/:id")
  getTicket(@Param("id") id: string) {
    return this.supportService.getTicketForAdmin(id);
  }

  @Post("tickets/:id/assign")
  assignTicket(@Request() req: any, @Param("id") id: string) {
    return this.supportService.assignTicket(id, req.user.id);
  }

  @Post("tickets/:id/messages")
  addMessage(
    @Request() req: any,
    @Param("id") id: string,
    @Body() dto: AdminReplyDto,
  ) {
    return this.supportService.addAdminMessage(id, req.user.id, dto);
  }

  @Post("tickets/:id/lock")
  lockChat(@Request() req: any, @Param("id") id: string) {
    return this.supportService.lockChat(id, req.user.id);
  }

  @Post("tickets/:id/unlock")
  unlockChat(
    @Request() req: any,
    @Param("id") id: string,
    @Body() dto: UnlockChatDto,
  ) {
    return this.supportService.unlockChat(id, req.user.id, dto);
  }

  @Post("tickets/:id/status")
  updateStatus(
    @Request() req: any,
    @Param("id") id: string,
    @Body() dto: UpdateTicketStatusDto,
  ) {
    return this.supportService.updateStatus(id, req.user.id, dto);
  }

  @Post("tickets/:id/read")
  markRead(@Param("id") id: string) {
    return this.supportService.markReadByAdmin(id);
  }

  @Get("attachments/:id/download-url")
  getDownloadUrl(@Param("id") id: string) {
    return this.supportService.getAttachmentDownloadUrlAdmin(id);
  }
}
