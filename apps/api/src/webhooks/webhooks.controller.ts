import {
  Controller,
  Post,
  Body,
  Param,
  HttpCode,
  HttpStatus,
  Req,
  Headers,
} from "@nestjs/common";
import { SkipThrottle } from "@nestjs/throttler";
import { Request } from "express";
import { WebhooksService } from "./webhooks.service";

@SkipThrottle({ short: true, medium: true, long: true })
@Controller("webhooks")
export class WebhooksController {
  constructor(private readonly webhooksService: WebhooksService) {}

  @Post(":marketplace")
  @HttpCode(HttpStatus.OK)
  async handle(
    @Param("marketplace") marketplaceParam: string,
    @Req() request: Request,
    @Body() body: unknown,
    @Headers() headers: Record<string, unknown>,
  ) {
    const result = await this.webhooksService.handleIncomingWebhook(
      marketplaceParam,
      {
        requestIp: request.ip,
        socketRemoteAddress: request.socket?.remoteAddress,
        xForwardedForRaw: request.headers["x-forwarded-for"],
        xRealIpRaw: request.headers["x-real-ip"],
        cfConnectingIpRaw: request.headers["cf-connecting-ip"],
      },
      body,
      headers,
      (request as Request & { rawBody?: Buffer }).rawBody,
    );

    // A documentação do Push Mechanism exige 2xx com corpo vazio para evitar retry.
    return marketplaceParam.trim().toUpperCase() === "SHOPEE"
      ? undefined
      : result;
  }
}
