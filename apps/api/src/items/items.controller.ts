import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Request,
  Res,
  UseGuards,
} from "@nestjs/common";
import type { Response } from "express";
import { JwtAuthGuard } from "../auth/auth.guard";
import { PermissionGuard } from "../common/permission.guard";
import { Permissions } from "../common/permissions.decorator";
import { ItemService } from "@orbmetrics/core";
import { BILLING_FEATURES } from "@orbmetrics/core/billing/billing-features";
import { RequiresBillingFeature } from "../common/billing-feature.decorator";
import { FilterItemsDto } from "./dto/filter-items.dto";
import { FilterAnalyticsDto } from "./dto/filter-analytics.dto";
import { UpdateItemCostDto } from "./dto/update-item-cost.dto";
import { BulkUpdateItemsDto } from "./dto/bulk-update-items.dto";
import { ItemAnalyticsQuery } from "./queries/item-analytics.query";
import { ItemDiagnosticsQuery } from "./queries/item-diagnostics.query";
import { FilterItemDiagnosticsDto } from "./dto/filter-item-diagnostics.dto";
import { UpdateItemVariationCostsDto } from "./dto/update-item-variation-costs.dto";

@Controller("items")
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequiresBillingFeature(BILLING_FEATURES.CORE_ANALYTICS)
export class ItemsController {
  constructor(
    private readonly itemService: ItemService,
    private readonly itemAnalyticsQuery: ItemAnalyticsQuery,
    private readonly itemDiagnosticsQuery: ItemDiagnosticsQuery,
  ) {}

  /**
   * GET /items?search=&minCost=&maxCost=&noCost=true&listingStatus=active|paused|all&marketplace=
   * Lista produtos do usuário com filtros.
   */
  @Get()
  @Permissions({ screen: "products.catalog", access: "read" })
  list(@Request() req: any, @Query() filters: FilterItemsDto) {
    const userId: string = req.user.ownerId ?? req.user.id;
    return this.itemService.listWithFilters(userId, filters);
  }

  /**
   * GET /items/export-csv — deve vir antes de /:id
   * Exporta produtos como CSV (aplica os mesmos filtros).
   */
  @Get("export-xlsx")
  @Permissions({ screen: "products.catalog", access: "read" })
  async exportXlsx(
    @Request() req: any,
    @Query() filters: FilterItemsDto,
    @Res() res: Response,
  ) {
    const userId: string = req.user.ownerId ?? req.user.id;
    const buffer = await this.itemService.exportXlsx(userId, filters);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", "attachment; filename=produtos.xlsx");
    res.send(buffer);
  }

  /**
   * GET /items/analytics
   * Retorna análise de performance por item com deltas de período e tags classificatórias.
   */
  @Get("analytics")
  @Permissions({ screen: "sales.analysis", access: "read" })
  async analytics(@Request() req: any, @Query() dto: FilterAnalyticsDto) {
    const userId: string = req.user.ownerId ?? req.user.id;
    const timezone: string = req.user.timezone ?? "America/Sao_Paulo";
    return this.itemAnalyticsQuery.execute(userId, dto, timezone);
  }

  @Get("diagnostics")
  @Permissions({ screen: "sales.analysis", access: "read" })
  async diagnostics(@Request() req: any, @Query() dto: FilterItemDiagnosticsDto) {
    const userId: string = req.user.ownerId ?? req.user.id;
    const timezone: string = req.user.timezone ?? "America/Sao_Paulo";
    return this.itemDiagnosticsQuery.execute(userId, dto, timezone);
  }

  @Get(":id/sku-editor")
  @Permissions({ screen: "products.catalog", access: "read" })
  async skuEditor(@Request() req: any, @Param("id") id: string) {
    const userId: string = req.user.ownerId ?? req.user.id;
    return this.itemService.getSkuEditor(id, userId);
  }

  @Patch(":id/variation-costs")
  @Permissions({ screen: "products.catalog", access: "write" })
  async updateVariationCosts(
    @Request() req: any,
    @Param("id") id: string,
    @Body() dto: UpdateItemVariationCostsDto,
  ) {
    const userId: string = req.user.ownerId ?? req.user.id;
    return this.itemService.updateVariationCosts(id, userId, dto.variations);
  }

  /**
   * PATCH /items/:id
   * Atualiza custo de um produto.
   */
  @Patch(":id")
  @Permissions({ screen: "products.catalog", access: "write" })
  async update(
    @Request() req: any,
    @Param("id") id: string,
    @Body() dto: UpdateItemCostDto,
  ) {
    const userId: string = req.user.ownerId ?? req.user.id;
    return this.itemService.updateCostData(id, userId, dto);
  }

  /**
   * POST /items/bulk-update
   * Importação em lote (planilha): atualiza apenas custo por externalId + conta; não altera SKU.
   */
  @Post("bulk-update")
  @Permissions({ screen: "products.catalog", access: "write" })
  async bulkUpdate(@Request() req: any, @Body() dto: BulkUpdateItemsDto) {
    const userId: string = req.user.ownerId ?? req.user.id;
    return this.itemService.bulkUpdateCostData(userId, dto.items);
  }

  /**
   * POST /items/bulk-update-by-sku
   * Atualiza custo de múltiplos produtos identificados pelo SKU.
   */
  @Post("bulk-update-by-sku")
  @Permissions({ screen: "products.catalog", access: "write" })
  async bulkUpdateBySku(
    @Request() req: any,
    @Body()
    body: { items: Array<{ sku: string; marketplaceAccountId: string; custo?: number }> },
  ) {
    const userId: string = req.user.ownerId ?? req.user.id;
    const items = body.items.map(({ sku, marketplaceAccountId, custo }) => ({
      sku,
      marketplaceAccountId,
      ...(custo !== undefined ? { cost: custo } : {}),
    }));
    return this.itemService.bulkUpdateBySku(userId, items);
  }
}
