import { Body, Controller, Get, Put, Query, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { OptionalJwtAuthGuard } from "../../auth/optional-jwt-auth.guard";
import { GetCookieConsentDto } from "./dto/get-cookie-consent.dto";
import { UpsertCookieConsentDto } from "./dto/upsert-cookie-consent.dto";
import {
  CookieConsentConfigResponse,
  CookieConsentResponse,
  CookieConsentService,
} from "./cookie-consent.service";

type OptionalAuthenticatedRequest = Request & {
  user?: { id?: string } | null;
};

@Controller("privacy/cookies")
@UseGuards(OptionalJwtAuthGuard)
export class CookieConsentController {
  constructor(private readonly cookieConsentService: CookieConsentService) {}

  @Get("config")
  getConfig(): CookieConsentConfigResponse {
    return this.cookieConsentService.getConfig();
  }

  @Get("consent")
  getConsent(@Query() dto: GetCookieConsentDto): Promise<CookieConsentResponse> {
    return this.cookieConsentService.getConsent(dto.subjectId);
  }

  @Put("consent")
  saveConsent(
    @Req() req: OptionalAuthenticatedRequest,
    @Body() dto: UpsertCookieConsentDto,
  ): Promise<CookieConsentResponse> {
    return this.cookieConsentService.saveConsent(dto, {
      userId: req.user?.id ?? null,
      requestIp: this.extractRequestIp(req),
      userAgent: this.extractHeader(req.headers["user-agent"]),
    });
  }

  private extractRequestIp(req: Request): string | null {
    const forwardedFor = this.extractHeader(req.headers["x-forwarded-for"]);
    if (forwardedFor) {
      return forwardedFor.split(",")[0]?.trim() || null;
    }

    return req.ip || req.socket.remoteAddress || null;
  }

  private extractHeader(value: string | string[] | undefined): string | null {
    if (Array.isArray(value)) {
      return value[0]?.trim() || null;
    }

    return value?.trim() || null;
  }
}
