import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Request,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import {
  SUPPORT_SERVICE,
  type ISupportService,
  CreateTicketDto,
  CreateSupportMessageDto,
} from "@orbmetrics/core";
import { Inject } from "@nestjs/common";
import { JwtAuthGuard } from "../auth/auth.guard";
import { SkipPermissions } from "../common/permissions.decorator";
import { AllowExpiredSubscription } from "../auth/allow-expired-subscription.decorator";

@Controller("support")
@SkipPermissions()
@UseGuards(JwtAuthGuard)
@AllowExpiredSubscription()
export class SupportController {
  constructor(
    @Inject(SUPPORT_SERVICE) private readonly supportService: ISupportService,
  ) {}

  private userId(req: any): string {
    return req.user.ownerId ?? req.user.id;
  }

  private requesterUserId(req: any): string {
    return req.user.id;
  }

  @Post("tickets")
  createTicket(@Request() req: any, @Body() dto: CreateTicketDto) {
    return this.supportService.createTicket(
      this.userId(req),
      dto,
      this.requesterUserId(req),
    );
  }

  @Get("tickets")
  getUserTickets(@Request() req: any) {
    return this.supportService.getUserTickets(this.userId(req));
  }

  @Get("tickets/:id")
  getTicket(@Request() req: any, @Param("id") id: string) {
    return this.supportService.getTicketForUser(id, this.userId(req));
  }

  @Post("tickets/:id/messages")
  addMessage(
    @Request() req: any,
    @Param("id") id: string,
    @Body() dto: CreateSupportMessageDto,
  ) {
    return this.supportService.addUserMessage(
      id,
      this.userId(req),
      dto,
      this.requesterUserId(req),
    );
  }

  @Post("tickets/:id/read")
  markRead(@Request() req: any, @Param("id") id: string) {
    return this.supportService.markReadByUser(id, this.userId(req));
  }

  @Get("tickets/:id/poll")
  poll(@Request() req: any, @Param("id") id: string) {
    return this.supportService.pollTicket(id, this.userId(req));
  }

  @Post("tickets/:id/attachments")
  @UseInterceptors(FileInterceptor("file", { limits: { fileSize: 6 * 1024 * 1024 } }))
  uploadAttachment(
    @Request() req: any,
    @Param("id") id: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (!file) throw new BadRequestException("Arquivo não enviado");
    return this.supportService.uploadAttachment(
      id,
      this.userId(req),
      file.buffer,
      file.originalname,
      file.mimetype,
      file.size,
    );
  }

  @Get("attachments/:id/download-url")
  getDownloadUrl(@Request() req: any, @Param("id") id: string) {
    return this.supportService.getAttachmentDownloadUrl(id, this.userId(req));
  }
}
