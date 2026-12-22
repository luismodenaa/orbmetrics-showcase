import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Post,
  Query,
  Request,
  UseGuards,
} from "@nestjs/common";
import { WebPushService } from "@orbmetrics/core";
import type {
  WebPushPublicConfig,
  WebPushStatus,
} from "@orbmetrics/core";
import { JwtAuthGuard } from "../auth/auth.guard";
import { AllowExpiredSubscription } from "../auth/allow-expired-subscription.decorator";
import {
  WebPushInstallationDto,
  WebPushSubscribeDto,
  WebPushUnsubscribeDto,
} from "./dto/web-push.dto";

type AuthenticatedWebPushRequest = {
  user: {
    id: string;
    isMember: boolean;
  };
};

@Controller("web-push")
@UseGuards(JwtAuthGuard)
@AllowExpiredSubscription()
export class WebPushController {
  constructor(private readonly webPushService: WebPushService) {}

  @Get("config")
  getConfig(
    @Request() request: AuthenticatedWebPushRequest,
  ): WebPushPublicConfig {
    this.assertOwner(request);
    return this.webPushService.getPublicConfig();
  }

  @Get("status")
  getStatus(
    @Request() request: AuthenticatedWebPushRequest,
    @Query("installationId") installationId?: string,
  ): Promise<WebPushStatus> {
    this.assertOwner(request);
    return this.webPushService.getStatus(request.user.id, installationId);
  }

  @Post("installation")
  recordInstallation(
    @Request() request: AuthenticatedWebPushRequest,
    @Body() dto: WebPushInstallationDto,
  ): Promise<WebPushStatus> {
    this.assertOwner(request);
    return this.webPushService.recordInstallation(request.user.id, dto);
  }

  @Post("subscription")
  subscribe(
    @Request() request: AuthenticatedWebPushRequest,
    @Body() dto: WebPushSubscribeDto,
  ): Promise<WebPushStatus> {
    this.assertOwner(request);
    return this.webPushService.subscribe(request.user.id, dto);
  }

  @Delete("subscription")
  async unsubscribe(
    @Request() request: AuthenticatedWebPushRequest,
    @Body() dto: WebPushUnsubscribeDto,
  ): Promise<{ ok: true }> {
    this.assertOwner(request);
    await this.webPushService.unsubscribe(request.user.id, dto.installationId);
    return { ok: true };
  }

  private assertOwner(request: AuthenticatedWebPushRequest): void {
    if (request.user.isMember) {
      throw new ForbiddenException(
        "Web Push está disponível somente para o dono da conta nesta versão",
      );
    }
  }
}
