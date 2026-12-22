import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Request,
  UseGuards,
} from "@nestjs/common";
import {
  FinancialEntryOrigin,
  FinancialRecurrenceFrequency,
} from "@prisma/client";
import {
  FinancialService,
  FinancialOverviewQuery,
  FinancialRecurrenceGenerationService,
  FinancialStatementSnapshotService,
} from "@orbmetrics/core";
import { BILLING_FEATURES } from "@orbmetrics/core/billing/billing-features";
import { JwtAuthGuard } from "../auth/auth.guard";
import { PermissionGuard } from "../common/permission.guard";
import { Permissions } from "../common/permissions.decorator";
import { CreateFinancialCategoryDto } from "./dto/create-financial-category.dto";
import { CreateFinancialEntryDto } from "./dto/create-financial-entry.dto";
import { CreateFinancialRecurrenceDto } from "./dto/create-financial-recurrence.dto";
import { FilterFinancialCategoriesDto } from "./dto/filter-financial-categories.dto";
import { FilterFinancialEntriesDto } from "./dto/filter-financial-entries.dto";
import { FilterFinancialRecurrencesDto } from "./dto/filter-financial-recurrences.dto";
import { GenerateFinancialRecurrencesDto } from "./dto/generate-financial-recurrences.dto";
import { GetFinancialDreDto } from "./dto/get-financial-dre.dto";
import { GetFinancialOverviewDto } from "./dto/get-financial-overview.dto";
import { RecomputeFinancialDreDto } from "./dto/recompute-financial-dre.dto";
import { UpdateFinancialCategoryDto } from "./dto/update-financial-category.dto";
import { UpdateFinancialEntryDto } from "./dto/update-financial-entry.dto";
import { UpdateFinancialRecurrenceDto } from "./dto/update-financial-recurrence.dto";
import { PosthogService } from "../posthog/posthog.service";
import { POSTHOG_API_EVENTS } from "../posthog/posthog-events";
import { RequiresBillingFeature } from "../common/billing-feature.decorator";

interface AuthenticatedRequest {
  user: {
    id: string;
    ownerId?: string | null;
    timezone?: string | null;
  };
}

@Controller("financial")
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequiresBillingFeature(BILLING_FEATURES.CORE_ANALYTICS)
export class FinancialController {
  constructor(
    private readonly financialService: FinancialService,
    private readonly financialOverviewQuery: FinancialOverviewQuery,
    private readonly statementService: FinancialStatementSnapshotService,
    private readonly recurrenceGenerationService: FinancialRecurrenceGenerationService,
    private readonly posthogService: PosthogService,
  ) {}

  @Get("overview")
  @Permissions({ screen: "financial.entries", access: "read" })
  getOverview(
    @Request() req: AuthenticatedRequest,
    @Query() query: GetFinancialOverviewDto,
  ) {
    return this.financialOverviewQuery.execute(this.userId(req), {
      ...query,
      timezone: req.user.timezone ?? "America/Sao_Paulo",
    });
  }

  @Get("overview/attention")
  @Permissions({ screen: "financial.entries", access: "read" })
  getOverviewAttention(
    @Request() req: AuthenticatedRequest,
    @Query() query: GetFinancialOverviewDto,
  ) {
    return this.financialOverviewQuery.executeAttention(this.userId(req), {
      ...query,
      timezone: req.user.timezone ?? "America/Sao_Paulo",
    });
  }

  @Get("dre")
  @RequiresBillingFeature(BILLING_FEATURES.FINANCIAL_DRE)
  @Permissions({ screen: "financial.dre", access: "read" })
  getDre(@Request() req: AuthenticatedRequest, @Query() query: GetFinancialDreDto) {
    return this.statementService.getDre(this.userId(req), {
      ...query,
      timezone: req.user.timezone ?? "America/Sao_Paulo",
    });
  }

  @Post("dre/recompute")
  @RequiresBillingFeature(BILLING_FEATURES.FINANCIAL_DRE)
  @Permissions({ screen: "financial.dre", access: "write" })
  recomputeDre(
    @Request() req: AuthenticatedRequest,
    @Body() dto: RecomputeFinancialDreDto,
  ) {
    return this.statementService.recompute(this.userId(req), {
      ...dto,
      timezone: req.user.timezone ?? "America/Sao_Paulo",
    });
  }

  @Get("categories")
  @Permissions({ screen: "financial.categories", access: "read" })
  listCategories(
    @Request() req: AuthenticatedRequest,
    @Query() filters: FilterFinancialCategoriesDto,
  ) {
    return this.financialService.listCategories(this.userId(req), filters);
  }

  @Post("categories")
  @Permissions({ screen: "financial.categories", access: "write" })
  createCategory(
    @Request() req: AuthenticatedRequest,
    @Body() dto: CreateFinancialCategoryDto,
  ) {
    return this.financialService.createCategory(this.userId(req), {
      ...dto,
      active: dto.active ?? true,
    });
  }

  @Patch("categories/:id")
  @Permissions({ screen: "financial.categories", access: "write" })
  updateCategory(
    @Request() req: AuthenticatedRequest,
    @Param("id") id: string,
    @Body() dto: UpdateFinancialCategoryDto,
  ) {
    return this.financialService.updateCategory(this.userId(req), id, dto);
  }

  @Delete("categories/:id")
  @Permissions({ screen: "financial.categories", access: "write" })
  deleteCategory(@Request() req: AuthenticatedRequest, @Param("id") id: string) {
    return this.financialService.deleteCategory(this.userId(req), id);
  }

  @Get("entries")
  @Permissions({ screen: "financial.entries", access: "read" })
  listEntries(
    @Request() req: AuthenticatedRequest,
    @Query() filters: FilterFinancialEntriesDto,
  ) {
    return this.financialService.listEntries(
      this.userId(req),
      filters,
      req.user.timezone ?? "America/Sao_Paulo",
    );
  }

  @Post("entries")
  @Permissions({ screen: "financial.entries", access: "write" })
  async createEntry(
    @Request() req: AuthenticatedRequest,
    @Body() dto: CreateFinancialEntryDto,
  ) {
    const entry = await this.financialService.createEntry(this.userId(req), {
      ...dto,
      origin: FinancialEntryOrigin.MANUAL,
      marketplaceAccountId: dto.marketplaceAccountId ?? null,
      cashDate: dto.cashDate ?? null,
      dueDate: dto.dueDate ?? null,
      description: dto.description ?? null,
      notes: dto.notes ?? null,
      dedupeKey: null,
      recurrenceId: null,
    });

    this.posthogService.captureForUser({
      user: req.user,
      event: POSTHOG_API_EVENTS.financialEntryCreated,
      properties: { type: dto.type },
      groups: marketplaceAccountGroup(dto.marketplaceAccountId),
    });

    return entry;
  }

  @Patch("entries/:id")
  @Permissions({ screen: "financial.entries", access: "write" })
  updateEntry(
    @Request() req: AuthenticatedRequest,
    @Param("id") id: string,
    @Body() dto: UpdateFinancialEntryDto,
  ) {
    return this.financialService.updateEntry(this.userId(req), id, dto);
  }

  @Delete("entries/:id")
  @Permissions({ screen: "financial.entries", access: "write" })
  async deleteEntry(
    @Request() req: AuthenticatedRequest,
    @Param("id") id: string,
  ) {
    await this.financialService.deleteEntry(this.userId(req), id);
    this.posthogService.captureForUser({
      user: req.user,
      event: POSTHOG_API_EVENTS.financialEntryDeleted,
    });
    return { ok: true };
  }

  @Get("recurrences")
  @Permissions({ screen: "financial.entries", access: "read" })
  listRecurrences(
    @Request() req: AuthenticatedRequest,
    @Query() filters: FilterFinancialRecurrencesDto,
  ) {
    return this.financialService.listRecurrences(this.userId(req), filters);
  }

  @Post("recurrences")
  @Permissions({ screen: "financial.entries", access: "write" })
  async createRecurrence(
    @Request() req: AuthenticatedRequest,
    @Body() dto: CreateFinancialRecurrenceDto,
  ) {
    const recurrence = await this.financialService.createRecurrence(
      this.userId(req),
      {
        ...dto,
        marketplaceAccountId: dto.marketplaceAccountId ?? null,
        frequency: dto.frequency ?? FinancialRecurrenceFrequency.MONTHLY,
        endDate: dto.endDate ?? null,
        active: dto.active ?? true,
        nextRunAt: dto.nextRunAt ?? dto.startDate,
      },
      req.user.timezone ?? "America/Sao_Paulo",
    );

    this.posthogService.captureForUser({
      user: req.user,
      event: POSTHOG_API_EVENTS.financialRecurrenceCreated,
      properties: {
        frequency: dto.frequency ?? FinancialRecurrenceFrequency.MONTHLY,
        type: dto.type,
      },
      groups: marketplaceAccountGroup(dto.marketplaceAccountId),
    });

    return recurrence;
  }

  @Post("recurrences/generate-due")
  @Permissions({ screen: "financial.entries", access: "write" })
  generateDueRecurrences(
    @Request() req: AuthenticatedRequest,
    @Body() dto: GenerateFinancialRecurrencesDto,
  ) {
    return this.recurrenceGenerationService.generateDue(
      this.userId(req),
      dto.asOf,
      req.user.timezone ?? "America/Sao_Paulo",
    );
  }

  @Patch("recurrences/:id")
  @Permissions({ screen: "financial.entries", access: "write" })
  updateRecurrence(
    @Request() req: AuthenticatedRequest,
    @Param("id") id: string,
    @Body() dto: UpdateFinancialRecurrenceDto,
  ) {
    return this.financialService.updateRecurrence(
      this.userId(req),
      id,
      dto,
      req.user.timezone ?? "America/Sao_Paulo",
    );
  }

  @Delete("recurrences/:id")
  @Permissions({ screen: "financial.entries", access: "write" })
  async deleteRecurrence(
    @Request() req: AuthenticatedRequest,
    @Param("id") id: string,
  ) {
    await this.financialService.deleteRecurrence(this.userId(req), id);
    this.posthogService.captureForUser({
      user: req.user,
      event: POSTHOG_API_EVENTS.financialRecurrenceDeleted,
    });
    return { ok: true };
  }

  private userId(req: AuthenticatedRequest): string {
    return req.user.ownerId ?? req.user.id;
  }
}

function marketplaceAccountGroup(
  marketplaceAccountId: string | undefined | null,
): Record<string, string> | undefined {
  return marketplaceAccountId
    ? { marketplace_account: marketplaceAccountId }
    : undefined;
}
