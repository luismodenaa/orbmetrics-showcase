import {
  FinancialCategory,
  FinancialCategoryType,
  FinancialDreGroup,
  FinancialEntry,
  FinancialEntryOrigin,
  FinancialEntryStatus,
  FinancialEntryType,
  FinancialRecurrence,
  FinancialRecurrenceFrequency,
  Marketplace,
} from "@prisma/client";
import type { ManualStatementTotals } from "../financial-statement.types";

export interface FinancialCategoryFilters {
  type?: FinancialCategoryType;
  active?: boolean;
}

export interface CreateFinancialCategoryData {
  userId: string | null;
  name: string;
  type: FinancialCategoryType;
  dreGroup: FinancialDreGroup;
  isSystem?: boolean;
  active?: boolean;
  sortOrder?: number;
}

export interface UpdateFinancialCategoryData {
  name?: string;
  type?: FinancialCategoryType;
  dreGroup?: FinancialDreGroup;
  active?: boolean;
  sortOrder?: number;
}

export interface FinancialEntryFilters {
  companyId?: string;
  accountIds?: string[];
  periodStart?: Date;
  periodEnd?: Date;
  type?: FinancialEntryType;
  status?: FinancialEntryStatus;
  categoryId?: string;
  dreGroup?: FinancialDreGroup;
  marketplaceAccountId?: string;
  marketplace?: Marketplace;
  origin?: FinancialEntryOrigin;
  search?: string;
  page?: number;
  limit?: number;
}

export interface CreateFinancialEntryData {
  userId: string;
  marketplaceAccountId?: string | null;
  categoryId: string;
  type: FinancialEntryType;
  origin: FinancialEntryOrigin;
  competenceDate: Date;
  cashDate?: Date | null;
  dueDate?: Date | null;
  amount: number;
  status: FinancialEntryStatus;
  description?: string | null;
  notes?: string | null;
  dedupeKey?: string | null;
  recurrenceId?: string | null;
}

export interface UpdateFinancialEntryData {
  marketplaceAccountId?: string | null;
  categoryId?: string;
  type?: FinancialEntryType;
  competenceDate?: Date;
  cashDate?: Date | null;
  dueDate?: Date | null;
  amount?: number;
  status?: FinancialEntryStatus;
  description?: string | null;
  notes?: string | null;
}

export interface FinancialEntryWithCategory extends FinancialEntry {
  category: FinancialCategory;
}

export interface FinancialEntrySummary {
  salesRevenue: number;
  marketplaceContributionAfterAds: number;
  manualRevenue: number;
  totalRevenue: number;
  totalExpenses: number;
  balance: number;
  count: number;
  pendingCount: number;
}

export interface PaginatedFinancialEntries {
  rows: FinancialEntryWithCategory[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  summary: FinancialEntrySummary;
}

export interface FinancialRecurrenceFilters {
  active?: boolean;
  marketplaceAccountId?: string;
  type?: FinancialEntryType;
  categoryId?: string;
  search?: string;
}

export interface FinancialOverviewAttentionFilters {
  accountIds?: string[];
  today: Date;
  upcomingEnd: Date;
}

export interface FinancialOverviewAttention {
  overdueEntries: number;
  upcomingEntries: number;
  pausedRecurrences: number;
  endingRecurrences: number;
  upcoming: Array<
    Pick<FinancialEntry, "id" | "description" | "amount" | "dueDate" | "type"> & {
      dueDate: Date;
      category: Pick<FinancialCategory, "id" | "name">;
    }
  >;
}

export interface GeneratedFinancialEntryData {
  userId: string;
  marketplaceAccountId?: string | null;
  categoryId: string;
  type: FinancialEntryType;
  origin: FinancialEntryOrigin;
  competenceDate: Date;
  cashDate?: Date | null;
  dueDate?: Date | null;
  amount: number;
  status: FinancialEntryStatus;
  description?: string | null;
  notes?: string | null;
  dedupeKey?: string | null;
  recurrenceId: string;
}

export interface FinancialRecurrenceMaterializationUpdate {
  id: string;
  nextRunAt: Date;
  active: boolean;
}

export interface CreateFinancialRecurrenceData {
  userId: string;
  marketplaceAccountId?: string | null;
  categoryId: string;
  type: FinancialEntryType;
  amount: number;
  description: string;
  frequency: FinancialRecurrenceFrequency;
  dayOfMonth: number;
  startDate: Date;
  endDate?: Date | null;
  nextRunAt: Date;
  active?: boolean;
}

export interface UpdateFinancialRecurrenceData {
  marketplaceAccountId?: string | null;
  categoryId?: string;
  type?: FinancialEntryType;
  amount?: number;
  description?: string;
  frequency?: FinancialRecurrenceFrequency;
  dayOfMonth?: number;
  startDate?: Date;
  endDate?: Date | null;
  nextRunAt?: Date;
  active?: boolean;
}

export interface FinancialRecurrenceWithCategory extends FinancialRecurrence {
  category: FinancialCategory;
}

export interface IFinancialRepository {
  ensureSystemCategories(data: CreateFinancialCategoryData[]): Promise<void>;
  findCategories(userId: string, filters: FinancialCategoryFilters): Promise<Array<FinancialCategory & { _count: { entries: number; recurrences: number } }>>;
  findCategoryForUser(userId: string, categoryId: string): Promise<FinancialCategory | null>;
  findCategoryByNameForUser(userId: string, name: string): Promise<FinancialCategory | null>;
  createCategory(data: CreateFinancialCategoryData): Promise<FinancialCategory>;
  updateCategory(id: string, data: UpdateFinancialCategoryData): Promise<FinancialCategory>;
  deleteCategory(id: string): Promise<void>;
  countCategoryUsage(categoryId: string): Promise<number>;

  findEntries(userId: string, filters: FinancialEntryFilters): Promise<PaginatedFinancialEntries>;
  findOverviewAttention(
    userId: string,
    filters: FinancialOverviewAttentionFilters,
  ): Promise<FinancialOverviewAttention>;
  aggregateManualStatementTotals(
    userId: string,
    filters: Required<Pick<FinancialEntryFilters, "periodStart" | "periodEnd">> &
      Pick<FinancialEntryFilters, "marketplaceAccountId" | "accountIds">,
  ): Promise<ManualStatementTotals>;
  aggregateManualStatementTotalsForPeriods(
    userId: string,
    filters: Pick<FinancialEntryFilters, "marketplaceAccountId" | "accountIds">,
    periods: Array<{ periodStart: Date; periodEnd: Date }>,
  ): Promise<ManualStatementTotals[]>;
  findEntryForUser(userId: string, id: string): Promise<FinancialEntry | null>;
  createEntry(data: CreateFinancialEntryData): Promise<FinancialEntryWithCategory>;
  updateEntry(id: string, data: UpdateFinancialEntryData): Promise<FinancialEntryWithCategory>;
  deleteEntry(id: string): Promise<void>;

  findRecurrences(userId: string, filters: FinancialRecurrenceFilters): Promise<FinancialRecurrenceWithCategory[]>;
  findDueRecurrences(asOf: Date, userId?: string): Promise<FinancialRecurrence[]>;
  findRecurrenceForUser(userId: string, id: string): Promise<FinancialRecurrence | null>;
  createRecurrence(data: CreateFinancialRecurrenceData): Promise<FinancialRecurrenceWithCategory>;
  updateRecurrence(id: string, data: UpdateFinancialRecurrenceData): Promise<FinancialRecurrenceWithCategory>;
  deleteRecurrence(id: string): Promise<void>;
  createGeneratedEntryIfMissing(data: GeneratedFinancialEntryData): Promise<boolean>;
  createGeneratedEntriesIfMissing(data: GeneratedFinancialEntryData[]): Promise<number>;
  updateRecurrenceMaterializationStates(
    updates: FinancialRecurrenceMaterializationUpdate[],
  ): Promise<void>;
}
