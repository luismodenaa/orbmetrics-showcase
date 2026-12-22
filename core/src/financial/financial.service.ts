import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  FinancialCategory,
  FinancialCategoryType,
  FinancialEntryStatus,
  FinancialEntryType,
  FinancialRecurrenceFrequency,
  FinancialRecurrence,
} from "@prisma/client";
import { MarketplaceAccountScopeService } from "../marketplace-accounts/marketplace-account-scope.service";
import { OrderCostsQuery } from "../orders/order-costs.query";
import { SnapshotRepository } from "../snapshots/snapshot.repository";
import { DEFAULT_FINANCIAL_CATEGORIES } from "./financial-default-categories";
import { FinancialRecurrenceGenerationService } from "./financial-recurrence-generation.service";
import { FinancialRepository } from "./financial.repository";
import { FinancialStatementSnapshotService } from "./financial-statement-snapshot.service";
import {
  CreateFinancialCategoryData,
  CreateFinancialEntryData,
  CreateFinancialRecurrenceData,
  FinancialEntryFilters,
  FinancialRecurrenceFilters,
  PaginatedFinancialEntries,
  UpdateFinancialCategoryData,
  UpdateFinancialEntryData,
  UpdateFinancialRecurrenceData,
} from "./interfaces/i-financial.repository";
import { IFinancialService } from "./interfaces/i-financial.service";

@Injectable()
export class FinancialService implements IFinancialService {
  constructor(
    private readonly financialRepository: FinancialRepository,
    private readonly snapshotRepository: SnapshotRepository,
    private readonly orderCostsQuery: OrderCostsQuery,
    private readonly statementService: FinancialStatementSnapshotService,
    private readonly scopeService: MarketplaceAccountScopeService,
    private readonly recurrenceGeneration: FinancialRecurrenceGenerationService,
  ) {}

  async listCategories(
    userId: string,
    filters: { type?: FinancialCategoryType; active?: boolean },
  ): Promise<Array<FinancialCategory & { usageCount: number }>> {
    await this.ensureSystemCategories();
    const rows = await this.financialRepository.findCategories(userId, filters);
    return rows.map((row) => ({
      ...row,
      usageCount: row._count.entries + row._count.recurrences,
    }));
  }

  async createCategory(
    userId: string,
    data: Omit<CreateFinancialCategoryData, "userId" | "isSystem">,
  ): Promise<FinancialCategory> {
    const name = this.normalizeCategoryName(data.name);
    await this.ensureCategoryNameAvailable(userId, name);
    return this.financialRepository.createCategory({
      ...data,
      name,
      userId,
      isSystem: false,
    });
  }

  async updateCategory(
    userId: string,
    id: string,
    data: UpdateFinancialCategoryData,
  ): Promise<FinancialCategory> {
    const category = await this.getEditableUserCategory(userId, id);
    if (category.isSystem) {
      throw new BadRequestException("Categorias do sistema não podem ser editadas");
    }
    if (data.type && data.type !== category.type) {
      const usage = await this.financialRepository.countCategoryUsage(id);
      if (usage > 0) {
        throw new BadRequestException(
          "Categorias em uso não podem mudar de tipo",
        );
      }
    }
    const nextData = { ...data };
    if (nextData.name !== undefined) {
      nextData.name = this.normalizeCategoryName(nextData.name);
      await this.ensureCategoryNameAvailable(userId, nextData.name, id);
    }
    return this.financialRepository.updateCategory(id, nextData);
  }

  async deleteCategory(
    userId: string,
    id: string,
  ): Promise<FinancialCategory | null> {
    const category = await this.getEditableUserCategory(userId, id);
    if (category.isSystem) {
      throw new BadRequestException("Categorias do sistema não podem ser excluídas");
    }

    const usage = await this.financialRepository.countCategoryUsage(id);
    if (usage > 0) {
      return this.financialRepository.updateCategory(id, { active: false });
    }

    await this.financialRepository.deleteCategory(id);
    return null;
  }

  async listEntries(
    userId: string,
    filters: FinancialEntryFilters,
    timezone?: string,
  ): Promise<PaginatedFinancialEntries> {
    this.validatePeriod(filters.periodStart, filters.periodEnd);
    let resolvedFilters = filters;
    if (filters.companyId || filters.marketplace || filters.marketplaceAccountId) {
      const accountIds = await this.scopeService.resolve(userId, {
        companyId: filters.companyId,
        marketplace: filters.marketplace,
        marketplaceAccountId: filters.marketplaceAccountId,
      });
      resolvedFilters = { ...filters, accountIds };
    }
    if (filters.categoryId) {
      await this.getCategoryForEntry(userId, filters.categoryId);
    }
    const tz = timezone ?? "America/Sao_Paulo";
    const anchor = this.recurrenceMaterializationAnchor(
      new Date(),
      filters.periodStart ?? undefined,
      filters.periodEnd ?? undefined,
    );
    await this.recurrenceGeneration.ensureMaterializedThrough(userId, anchor, tz);
    const result = await this.financialRepository.findEntries(userId, resolvedFilters);
    const marketplaceContributionAfterAds =
      await this.getMarketplaceContributionAfterAdsForEntriesSummary(
        userId,
        resolvedFilters,
        tz,
      );
    if (marketplaceContributionAfterAds === 0) return result;

    result.summary = {
      ...result.summary,
      salesRevenue: marketplaceContributionAfterAds,
      marketplaceContributionAfterAds,
      totalRevenue: this.round(
        result.summary.manualRevenue + marketplaceContributionAfterAds,
      ),
      balance: this.round(result.summary.balance + marketplaceContributionAfterAds),
    };
    return result;
  }

  /**
   * Entries for read-only consumers (customer MCP): no recurrence
   * materialization, no system-category seeding and no marketplace summary.
   */
  async listEntriesReadOnly(
    userId: string,
    filters: FinancialEntryFilters,
  ): Promise<PaginatedFinancialEntries> {
    this.validatePeriod(filters.periodStart, filters.periodEnd);
    return this.financialRepository.findEntries(userId, filters);
  }

  async createEntry(
    userId: string,
    data: Omit<CreateFinancialEntryData, "userId">,
  ) {
    await this.validateEntryPayload(userId, data.categoryId, data.type);
    const marketplaceAccountId = await this.resolveOptionalMarketplaceAccount(
      userId,
      data.marketplaceAccountId,
    );
    const entry = await this.financialRepository.createEntry({
      ...data,
      userId,
      marketplaceAccountId,
      description: this.normalizeOptionalText(data.description),
      notes: this.normalizeOptionalText(data.notes),
    });
    await this.statementService.markStaleForEntryDate(
      userId,
      entry.competenceDate,
      entry.marketplaceAccountId,
    );
    return entry;
  }

  async updateEntry(
    userId: string,
    id: string,
    data: UpdateFinancialEntryData,
  ) {
    const existing = await this.financialRepository.findEntryForUser(userId, id);
    if (!existing) throw new NotFoundException("Lançamento financeiro não encontrado");

    const categoryId = data.categoryId ?? existing.categoryId;
    const type = data.type ?? existing.type;
    await this.validateEntryPayload(userId, categoryId, type);
    const nextData = { ...data };
    if (nextData.marketplaceAccountId !== undefined) {
      nextData.marketplaceAccountId = await this.resolveOptionalMarketplaceAccount(
        userId,
        nextData.marketplaceAccountId,
      );
    }
    if (nextData.description !== undefined) {
      nextData.description = this.normalizeOptionalText(nextData.description);
    }
    if (nextData.notes !== undefined) {
      nextData.notes = this.normalizeOptionalText(nextData.notes);
    }
    const updated = await this.financialRepository.updateEntry(id, nextData);
    await Promise.all([
      this.statementService.markStaleForEntryDate(
        userId,
        existing.competenceDate,
        existing.marketplaceAccountId,
      ),
      this.statementService.markStaleForEntryDate(
        userId,
        updated.competenceDate,
        updated.marketplaceAccountId,
      ),
    ]);
    return updated;
  }

  async deleteEntry(userId: string, id: string): Promise<void> {
    const existing = await this.financialRepository.findEntryForUser(userId, id);
    if (!existing) throw new NotFoundException("Lançamento financeiro não encontrado");
    await this.financialRepository.deleteEntry(id);
    await this.statementService.markStaleForEntryDate(
      userId,
      existing.competenceDate,
      existing.marketplaceAccountId,
    );
  }

  async listRecurrences(
    userId: string,
    filters: FinancialRecurrenceFilters,
  ): Promise<FinancialRecurrence[]> {
    if (filters.marketplaceAccountId) {
      await this.scopeService.resolve(userId, {
        marketplaceAccountId: filters.marketplaceAccountId,
      });
    }
    return this.financialRepository.findRecurrences(userId, filters);
  }

  async createRecurrence(
    userId: string,
    data: Omit<CreateFinancialRecurrenceData, "userId">,
    timezone?: string,
  ) {
    await this.validateEntryPayload(userId, data.categoryId, data.type);
    this.validateRecurrenceDates(data.startDate, data.endDate);
    const marketplaceAccountId = await this.resolveOptionalMarketplaceAccount(
      userId,
      data.marketplaceAccountId,
    );
    const created = await this.financialRepository.createRecurrence({
      ...data,
      userId,
      marketplaceAccountId,
      frequency: data.frequency ?? FinancialRecurrenceFrequency.MONTHLY,
      description: this.normalizeRequiredText(data.description, "Descrição"),
    });
    await this.recurrenceGeneration.ensureRecurrenceMaterializedThrough(
      userId,
      created,
      new Date(),
      timezone ?? "America/Sao_Paulo",
    );
    return created;
  }

  async updateRecurrence(
    userId: string,
    id: string,
    data: UpdateFinancialRecurrenceData,
    timezone?: string,
  ) {
    const existing = await this.financialRepository.findRecurrenceForUser(userId, id);
    if (!existing) throw new NotFoundException("Recorrência financeira não encontrada");

    const categoryId = data.categoryId ?? existing.categoryId;
    const type = data.type ?? existing.type;
    await this.validateEntryPayload(userId, categoryId, type);
    this.validateRecurrenceDates(
      data.startDate ?? existing.startDate,
      data.endDate === undefined ? existing.endDate : data.endDate,
    );
    const nextData = { ...data };
    if (nextData.marketplaceAccountId !== undefined) {
      nextData.marketplaceAccountId = await this.resolveOptionalMarketplaceAccount(
        userId,
        nextData.marketplaceAccountId,
      );
    }
    if (nextData.description !== undefined) {
      nextData.description = this.normalizeRequiredText(
        nextData.description,
        "Descrição",
      );
    }
    const updated = await this.financialRepository.updateRecurrence(id, nextData);
    await this.recurrenceGeneration.ensureRecurrenceMaterializedThrough(
      userId,
      updated,
      new Date(),
      timezone ?? "America/Sao_Paulo",
    );
    return updated;
  }

  async deleteRecurrence(userId: string, id: string): Promise<void> {
    const existing = await this.financialRepository.findRecurrenceForUser(userId, id);
    if (!existing) throw new NotFoundException("Recorrência financeira não encontrada");
    await this.financialRepository.deleteRecurrence(id);
  }

  private async ensureSystemCategories(): Promise<void> {
    await this.financialRepository.ensureSystemCategories(
      DEFAULT_FINANCIAL_CATEGORIES.map((category) => ({
        ...category,
        userId: null,
        isSystem: true,
        active: true,
      })),
    );
  }

  private async getEditableUserCategory(
    userId: string,
    id: string,
  ): Promise<FinancialCategory> {
    const category = await this.financialRepository.findCategoryForUser(userId, id);
    if (!category) throw new NotFoundException("Categoria financeira não encontrada");
    if (category.userId !== userId) {
      throw new BadRequestException("Categoria do sistema não pode ser alterada");
    }
    return category;
  }

  private async getCategoryForEntry(
    userId: string,
    categoryId: string,
  ): Promise<FinancialCategory> {
    await this.ensureSystemCategories();
    const category = await this.financialRepository.findCategoryForUser(
      userId,
      categoryId,
    );
    if (!category || !category.active) {
      throw new BadRequestException("Categoria financeira inválida ou inativa");
    }
    return category;
  }

  private async validateEntryPayload(
    userId: string,
    categoryId: string,
    type: FinancialEntryType,
  ): Promise<void> {
    const category = await this.getCategoryForEntry(userId, categoryId);
    if (type === FinancialEntryType.REVENUE && category.type !== FinancialCategoryType.REVENUE) {
      throw new BadRequestException("Receita precisa usar categoria de receita");
    }
    if (
      type !== FinancialEntryType.REVENUE &&
      category.type !== FinancialCategoryType.EXPENSE
    ) {
      throw new BadRequestException("Despesa, retirada ou ajuste precisam usar categoria de despesa");
    }
  }

  private async ensureCategoryNameAvailable(
    userId: string,
    name: string,
    ignoreId?: string,
  ): Promise<void> {
    await this.ensureSystemCategories();
    const existing = await this.financialRepository.findCategoryByNameForUser(
      userId,
      name,
    );
    if (existing && existing.id !== ignoreId) {
      throw new BadRequestException("Já existe uma categoria financeira com este nome");
    }
  }

  private normalizeCategoryName(name: string): string {
    return this.normalizeRequiredText(name, "Nome");
  }

  private normalizeRequiredText(value: string, field: string): string {
    const normalized = value.trim();
    if (!normalized) {
      throw new BadRequestException(`${field} não pode ficar vazio`);
    }
    return normalized;
  }

  private normalizeOptionalText(value: string | null | undefined): string | null {
    if (value === null || value === undefined) return null;
    const normalized = value.trim();
    return normalized ? normalized : null;
  }

  private async resolveOptionalMarketplaceAccount(
    userId: string,
    marketplaceAccountId: string | null | undefined,
  ): Promise<string | null> {
    if (marketplaceAccountId === null || marketplaceAccountId === undefined) {
      return null;
    }
    const normalized = marketplaceAccountId.trim();
    if (!normalized) {
      throw new BadRequestException("marketplaceAccountId inválido");
    }
    await this.scopeService.resolve(userId, { marketplaceAccountId: normalized });
    return normalized;
  }

  /** Garante materialização até cobrir o recorte do filtro (fim do mês do max entre agora, início e fim do período). */
  private recurrenceMaterializationAnchor(now: Date, periodStart?: Date, periodEnd?: Date): Date {
    let t = now.getTime();
    if (periodEnd && !Number.isNaN(periodEnd.getTime())) {
      t = Math.max(t, periodEnd.getTime());
    }
    if (periodStart && !Number.isNaN(periodStart.getTime())) {
      t = Math.max(t, periodStart.getTime());
    }
    return new Date(t);
  }

  private validatePeriod(periodStart?: Date, periodEnd?: Date): void {
    if (periodStart && periodEnd && periodStart > periodEnd) {
      throw new BadRequestException("periodStart não pode ser maior que periodEnd");
    }
  }

  private validateRecurrenceDates(startDate: Date, endDate?: Date | null): void {
    if (endDate && startDate > endDate) {
      throw new BadRequestException("startDate não pode ser maior que endDate");
    }
  }

  private async getMarketplaceContributionAfterAdsForEntriesSummary(
    userId: string,
    filters: FinancialEntryFilters,
    timezone: string,
  ): Promise<number> {
    if (!filters.periodStart || !filters.periodEnd) return 0;
    if (filters.categoryId || filters.origin) return 0;
    if (filters.type && filters.type !== FinancialEntryType.REVENUE) return 0;
    if (filters.status && filters.status !== FinancialEntryStatus.PAID) return 0;

    const accountIds = filters.accountIds;
    const snapshotFilters = {
      dateFrom: filters.periodStart,
      dateTo: filters.periodEnd,
      ...(accountIds
        ? { accountIds }
        : filters.marketplace
          ? { marketplace: filters.marketplace }
          : {}),
    };

    const [rows, adSpend, cmvAndTaxes, marketplaceFees, shippingCosts, accountTaxes] =
      await Promise.all([
        this.snapshotRepository.getRevenue(userId, snapshotFilters),
        this.snapshotRepository.sumAdSpend(userId, snapshotFilters),
        this.snapshotRepository.getCmvAndTaxes(userId, snapshotFilters),
        this.orderCostsQuery.sumFees(
          userId,
          filters.periodStart,
          filters.periodEnd,
          timezone,
          filters.marketplace,
          accountIds,
        ),
        this.orderCostsQuery.sumShipping(
          userId,
          filters.periodStart,
          filters.periodEnd,
          timezone,
          filters.marketplace,
          accountIds,
        ),
        this.orderCostsQuery.sumAccountTax(
          userId,
          filters.periodStart,
          filters.periodEnd,
          timezone,
          filters.marketplace,
          accountIds,
        ),
      ]);
    const grossRevenue = rows.reduce((sum, row) => sum + row.revenue, 0);
    return this.round(
      grossRevenue -
        marketplaceFees -
        shippingCosts -
        accountTaxes -
        cmvAndTaxes.cmv -
        cmvAndTaxes.taxes -
        adSpend,
    );
  }

  private round(value: number): number {
    return Math.round(value * 100) / 100;
  }
}
