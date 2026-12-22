import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Query,
  Body,
  Header,
  Request,
  UseGuards,
  NotFoundException,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { SystemRole } from "@prisma/client";
import { AdminGuard } from "./admin.guard";
import { AdminService } from "./admin.service";
import { AdminSupportAccessService } from "./admin-support-access.service";
import {
  UpdateQueueConfigDto,
  UpdateSchedulerConfigDto,
  VisitsBackfillDto,
  ShopeeAdsBackfillDto,
} from "./dto/admin-queue-config.dto";
import type {
  OperationalSyncFailureAdminFilters,
} from "@orbmetrics/core";
import { AdminOperationalSyncFailureBulkActionDto } from "./dto/admin-operational-sync-failures.dto";
import {
  AdminEmailPreviewDto,
  AdminEmailSendDto,
} from "./dto/admin-email-broadcast.dto";
import {
  AdminAuditEventsQueryDto,
  AdminSyncEventsQueryDto,
  AdminWorkerJobExecutionsQueryDto,
} from "./dto/admin-observability.dto";

@Controller("admin")
@UseGuards(AuthGuard("jwt"), AdminGuard)
export class AdminController {
  constructor(
    private readonly adminService: AdminService,
    private readonly supportAccessService: AdminSupportAccessService,
  ) {}

  @Get("stats")
  getStats() {
    return this.adminService.getStats();
  }

  @Get("queues")
  getQueues() {
    return this.adminService.getQueues();
  }

  @Get("queues/failed-jobs")
  getFailedJobs(
    @Query("page") page = "1",
    @Query("pageSize") pageSize = "20",
  ) {
    return this.adminService.getFailedJobs(
      parseInt(page, 10),
      parseInt(pageSize, 10),
    );
  }

  @Get("schedulers")
  getSchedulers() {
    return this.adminService.getSchedulers();
  }

  @Get("schedulers/config")
  getSchedulerConfigs() {
    return this.adminService.getSchedulerConfigs();
  }

  @Patch("schedulers/:name/config")
  updateSchedulerConfig(
    @Param("name") name: string,
    @Body() dto: UpdateSchedulerConfigDto,
  ) {
    return this.adminService.updateSchedulerConfig(name, dto);
  }

  @Post("schedulers/:name/run")
  runSchedulerNow(@Param("name") name: string) {
    return this.adminService.runSchedulerNow(name);
  }

  @Post("schedulers/:name/pause")
  pauseScheduler(@Param("name") name: string) {
    return this.adminService.setSchedulerEnabled(name, false);
  }

  @Post("schedulers/:name/resume")
  resumeScheduler(@Param("name") name: string) {
    return this.adminService.setSchedulerEnabled(name, true);
  }

  @Post("visits/backfill")
  enqueueVisitsBackfill(@Body() dto: VisitsBackfillDto) {
    return this.adminService.enqueueVisitsBackfill(dto);
  }

  @Post("shopee-ads/backfill")
  enqueueShopeeAdsBackfill(@Body() dto: ShopeeAdsBackfillDto) {
    return this.adminService.enqueueShopeeAdsBackfill(dto);
  }

  @Get("events")
  getEvents(@Query() query: AdminSyncEventsQueryDto) {
    return this.adminService.getSyncEvents(
      {
        marketplaceAccountId: query.marketplaceAccountId,
        userId: query.userId,
        marketplace: query.marketplace,
        queueName: query.queueName,
        source: query.source,
        phase: query.phase,
        eventType: query.eventType,
        status: query.status,
        jobId: query.jobId,
        from: query.from,
        to: query.to,
      },
      query.page,
      query.pageSize,
    );
  }

  @Get("audit-events")
  getAuditEvents(@Query() query: AdminAuditEventsQueryDto) {
    return this.adminService.getAuditEvents(query);
  }

  @Get("job-executions")
  getJobExecutions(@Query() query: AdminWorkerJobExecutionsQueryDto) {
    return this.adminService.getWorkerJobExecutions(query);
  }

  @Get("worker-heartbeats")
  getWorkerHeartbeats() {
    return this.adminService.getWorkerHeartbeats();
  }

  @Get("operational-failures")
  getOperationalFailures(
    @Query("marketplaceAccountId") marketplaceAccountId?: string,
    @Query("userId") userId?: string,
    @Query("marketplace")
    marketplace?: OperationalSyncFailureAdminFilters["marketplace"],
    @Query("queueName") queueName?: string,
    @Query("source") source?: string,
    @Query("phase") phase?: string,
    @Query("status") status?: string,
    @Query("classification") classification?: string,
    @Query("resourceType") resourceType?: string,
    @Query("isSystemic") isSystemic?: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("page") page = "1",
    @Query("pageSize") pageSize = "50",
  ) {
    return this.adminService.getOperationalFailures(
      {
        marketplaceAccountId,
        userId,
        marketplace,
        queueName,
        source,
        phase,
        status,
        classification,
        resourceType,
        isSystemic:
          isSystemic === "true"
            ? true
            : isSystemic === "false"
              ? false
              : undefined,
        from,
        to,
      },
      parseInt(page, 10),
      parseInt(pageSize, 10),
    );
  }

  @Post("operational-failures/retry")
  async retryOperationalFailures(
    @Body() dto: AdminOperationalSyncFailureBulkActionDto,
  ) {
    await this.adminService.retryOperationalFailures(dto.ids, dto.note);
    return { ok: true };
  }

  @Patch("operational-failures/ignore")
  async ignoreOperationalFailures(
    @Body() dto: AdminOperationalSyncFailureBulkActionDto,
  ) {
    await this.adminService.ignoreOperationalFailures(dto.ids, dto.note);
    return { ok: true };
  }

  @Delete("operational-failures")
  async discardOperationalFailures(
    @Body() dto: AdminOperationalSyncFailureBulkActionDto,
  ) {
    await this.adminService.discardOperationalFailures(dto.ids, dto.note);
    return { ok: true };
  }

  @Get("queues/config")
  getQueueConfigs() {
    return this.adminService.getQueueConfigs();
  }

  @Patch("queues/:name/config")
  updateQueueConfig(
    @Param("name") name: string,
    @Body() dto: UpdateQueueConfigDto,
  ) {
    return this.adminService.updateQueueConfig(name, dto);
  }

  @Post("queues/:queue/clear")
  clearQueuePendingJobs(@Param("queue") queue: string) {
    return this.adminService.clearQueuePendingJobs(queue);
  }

  @Delete("queues/:queue/jobs/:id")
  async stopJob(@Param("queue") queue: string, @Param("id") id: string) {
    try {
      await this.adminService.stopJob(queue, id);
      return { ok: true };
    } catch (err: unknown) {
      if (err instanceof Error && err.message.includes("not found")) {
        throw new NotFoundException(err.message);
      }
      throw err;
    }
  }

  @Post("queues/:queue/jobs/:id/retry")
  async retryJob(@Param("queue") queue: string, @Param("id") id: string) {
    try {
      await this.adminService.retryJob(queue, id);
      return { ok: true };
    } catch (err: unknown) {
      if (err instanceof Error && err.message.includes("not found")) {
        throw new NotFoundException(err.message);
      }
      throw err;
    }
  }

  @Get("users")
  getUsers(
    @Query("search") search?: string,
    @Query("role") role?: SystemRole,
    @Query("hasMarketplace") hasMarketplace?: string,
    @Query("page") page = "1",
    @Query("pageSize") pageSize = "20",
  ) {
    return this.adminService.getUsers({
      search,
      role,
      hasMarketplace:
        hasMarketplace === "true"
          ? true
          : hasMarketplace === "false"
            ? false
            : undefined,
      page: parseInt(page, 10),
      pageSize: parseInt(pageSize, 10),
    });
  }

  @Post("users/:id/support-access")
  @Header("Cache-Control", "no-store")
  @Header("Pragma", "no-cache")
  createSupportAccess(
    @Request() request: { user: { id: string } },
    @Param("id") userId: string,
  ) {
    return this.supportAccessService.create(request.user.id, userId);
  }

  @Get("presence")
  getPresence() {
    return this.adminService.getPresence();
  }

  @Post("emails/preview")
  previewEmail(@Body() dto: AdminEmailPreviewDto) {
    return this.adminService.previewEmail(dto);
  }

  @Post("emails/send")
  sendEmailBroadcast(@Request() req: any, @Body() dto: AdminEmailSendDto) {
    return this.adminService.sendEmailBroadcast(dto, req.user.id);
  }

  @Get("emails/recipients-count")
  countEmailRecipients(
    @Query("mode") mode: "all" | "selected" = "all",
    @Query("userIds") userIds?: string,
  ) {
    return this.adminService.countEmailRecipients(
      mode,
      userIds ? userIds.split(",").filter(Boolean) : undefined,
    );
  }

  @Post("users/:id/clear-cache")
  clearUserCache(@Param("id") id: string) {
    return this.adminService.clearUserCache(id);
  }

  @Post("users/:id/sync")
  async forceSync(
    @Param("id") id: string,
    @Body()
    body?: {
      dateFrom?: string;
      dateTo?: string;
      marketplaceAccountId?: string;
    },
  ) {
    await this.adminService.forceSync(
      id,
      body?.dateFrom,
      body?.dateTo,
      body?.marketplaceAccountId,
    );
    return { ok: true };
  }
}
