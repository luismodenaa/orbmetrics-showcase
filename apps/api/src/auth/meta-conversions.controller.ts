import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Post,
  Request,
  UseGuards,
} from "@nestjs/common";
import { ArrayMaxSize, IsArray, IsString, MaxLength } from "class-validator";
import { MetaConversionsService } from "@orbmetrics/core";
import { JwtAuthGuard } from "./auth.guard";
import { AllowExpiredSubscription } from "./allow-expired-subscription.decorator";

export class AcknowledgeMetaConversionsDto {
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(255, { each: true })
  eventIds: string[];
}

type MetaRequest = { user: { id: string; authPurpose: string } };

@Controller("auth/meta-conversions")
@UseGuards(JwtAuthGuard)
@AllowExpiredSubscription()
export class MetaConversionsController {
  constructor(private readonly service: MetaConversionsService) {}

  @Get()
  pending(@Request() request: MetaRequest) {
    this.assertUser(request);
    return this.service.pendingBrowser(request.user.id);
  }

  @Post("acknowledge")
  acknowledge(
    @Request() request: MetaRequest,
    @Body() dto: AcknowledgeMetaConversionsDto,
  ) {
    this.assertUser(request);
    return this.service.acknowledgeBrowser(request.user.id, dto.eventIds);
  }

  private assertUser(request: MetaRequest): void {
    if (request.user.authPurpose !== "user_access")
      throw new ForbiddenException("Sessão de usuário necessária");
  }
}
