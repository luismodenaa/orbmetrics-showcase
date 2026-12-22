import {
  Body,
  Controller,
  Delete,
  Get,
  Logger,
  MessageEvent,
  Param,
  Post,
  Request,
  Sse,
  UseGuards,
} from "@nestjs/common";
import { SkipThrottle } from "@nestjs/throttler";
import { Observable } from "rxjs";
import { JwtAuthGuard } from "../auth/auth.guard";
import { PermissionGuard } from "../common/permission.guard";
import { Permissions } from "../common/permissions.decorator";
import { PosthogService } from "../posthog/posthog.service";
import { POSTHOG_API_EVENTS } from "../posthog/posthog-events";
import { PositioningService } from "./positioning.service";
import { SearchPositioningDto } from "./dto/search-positioning.dto";
import type {
  PositioningAnalysisHistoryResponse,
  PositioningAnalysisState,
} from "@orbmetrics/core";
import { BILLING_FEATURES } from "@orbmetrics/core/billing/billing-features";
import { RequiresBillingFeature } from "../common/billing-feature.decorator";

@Controller("dashboard/ads/positioning")
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequiresBillingFeature(BILLING_FEATURES.MARKET_INTELLIGENCE)
export class PositioningController {
  private readonly logger = new Logger(PositioningController.name);

  constructor(
    private readonly positioningService: PositioningService,
    private readonly posthogService: PosthogService,
  ) {}

  @Post()
  @Permissions({ screen: "ads.positioning", access: "read" })
  async enqueue(
    @Request() req: any,
    @Body() body: SearchPositioningDto,
  ): Promise<PositioningAnalysisState> {
    const userId: string = req.user.ownerId ?? req.user.id;
    const state = await this.positioningService.enqueueSearch({
      userId,
      requestedByUserId: req.user.id,
      marketplaceAccountId: body.marketplaceAccountId,
      query: body.q,
    });

    this.logger.log(
      `[positioning] enqueue requestId=${state.requestId} jobId=${state.jobId ?? "-"} userId=${userId} marketplaceAccountId=${body.marketplaceAccountId} query=${JSON.stringify(state.query)} status=${state.status}`,
    );
    this.capturePositioningSearchRequested(req.user, state);

    return state;
  }

  @Get("history")
  @Permissions({ screen: "ads.positioning", access: "read" })
  getHistory(@Request() req: any): Promise<PositioningAnalysisHistoryResponse> {
    const userId: string = req.user.ownerId ?? req.user.id;
    return this.positioningService.getHistory(userId);
  }

  @Delete("history/:requestId")
  @Permissions({ screen: "ads.positioning", access: "read" })
  async removeHistoryEntry(
    @Request() req: any,
    @Param("requestId") requestId: string,
  ): Promise<void> {
    const userId: string = req.user.ownerId ?? req.user.id;
    await this.positioningService.removeHistoryEntry(userId, requestId);
  }

  @Get(":requestId")
  @Permissions({ screen: "ads.positioning", access: "read" })
  getState(
    @Request() req: any,
    @Param("requestId") requestId: string,
  ): Promise<PositioningAnalysisState> {
    const userId: string = req.user.ownerId ?? req.user.id;
    return this.positioningService.getState(userId, requestId);
  }

  @SkipThrottle({ short: true, medium: true, long: true })
  @Sse(":requestId/stream")
  @Permissions({ screen: "ads.positioning", access: "read" })
  stream(
    @Request() req: any,
    @Param("requestId") requestId: string,
  ): Observable<MessageEvent> {
    const userId: string = req.user.ownerId ?? req.user.id;
    return this.positioningService.createStream(userId, requestId);
  }

  private capturePositioningSearchRequested(
    user: {
      id: string;
      ownerId?: string | null;
      ownerName?: string | null;
      isMember?: boolean | null;
    },
    state: PositioningAnalysisState,
  ): void {
    const queryWords = state.query
      .split(" ")
      .filter((word) => word.length > 0).length;

    this.posthogService.captureForUser({
      user,
      event: POSTHOG_API_EVENTS.positioningSearchRequested,
      properties: {
        request_id: state.requestId,
        job_id: state.jobId,
        marketplace_account_id: state.marketplaceAccountId,
        marketplace: state.marketplace,
        seller_name: state.sellerName ?? undefined,
        query: state.query,
        query_length: state.query.length,
        query_word_count: queryWords,
        status: state.status,
        from_cache: state.jobId === null,
      },
      groups: { marketplace_account: state.marketplaceAccountId },
    });
  }
}
