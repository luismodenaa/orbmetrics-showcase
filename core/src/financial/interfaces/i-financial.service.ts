import {
  FinancialCategory,
  FinancialCategoryType,
  FinancialEntry,
  FinancialRecurrence,
} from "@prisma/client";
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
} from "./i-financial.repository";

export interface IFinancialService {
  listCategories(
    userId: string,
    filters: { type?: FinancialCategoryType; active?: boolean },
  ): Promise<Array<FinancialCategory & { usageCount: number }>>;

  createCategory(
    userId: string,
    data: Omit<CreateFinancialCategoryData, "userId" | "isSystem">,
  ): Promise<FinancialCategory>;

  updateCategory(
    userId: string,
    id: string,
    data: UpdateFinancialCategoryData,
  ): Promise<FinancialCategory>;

  deleteCategory(userId: string, id: string): Promise<FinancialCategory | null>;

  listEntries(
    userId: string,
    filters: FinancialEntryFilters,
    timezone?: string,
  ): Promise<PaginatedFinancialEntries>;

  createEntry(
    userId: string,
    data: Omit<CreateFinancialEntryData, "userId">,
  ): Promise<FinancialEntry>;

  updateEntry(
    userId: string,
    id: string,
    data: UpdateFinancialEntryData,
  ): Promise<FinancialEntry>;

  deleteEntry(userId: string, id: string): Promise<void>;

  listRecurrences(
    userId: string,
    filters: FinancialRecurrenceFilters,
  ): Promise<FinancialRecurrence[]>;

  createRecurrence(
    userId: string,
    data: Omit<CreateFinancialRecurrenceData, "userId">,
    timezone?: string,
  ): Promise<FinancialRecurrence>;

  updateRecurrence(
    userId: string,
    id: string,
    data: UpdateFinancialRecurrenceData,
    timezone?: string,
  ): Promise<FinancialRecurrence>;

  deleteRecurrence(userId: string, id: string): Promise<void>;
}
