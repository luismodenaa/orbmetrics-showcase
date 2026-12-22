import {
  FinancialEntryOrigin,
  FinancialEntryStatus,
  FinancialEntryType,
  FinancialDreGroup,
  Marketplace,
} from "@prisma/client";
import { Transform, Type } from "class-transformer";
import { IsDate, IsEnum, IsInt, IsOptional, IsString, Max, Min } from "class-validator";
import {
  parseDateOnlyToUtcEndKey,
  parseDateOnlyToUtcKey,
} from "./financial-date.transform";

export class FilterFinancialEntriesDto {
  @IsOptional()
  @IsString()
  companyId?: string;

  @IsOptional()
  @Transform(({ value }) => parseDateOnlyToUtcKey(value))
  @IsDate()
  periodStart?: Date;

  @IsOptional()
  @Transform(({ value }) => parseDateOnlyToUtcEndKey(value))
  @IsDate()
  periodEnd?: Date;

  @IsOptional()
  @IsEnum(FinancialEntryType)
  type?: FinancialEntryType;

  @IsOptional()
  @IsEnum(FinancialEntryStatus)
  status?: FinancialEntryStatus;

  @IsOptional()
  @IsString()
  categoryId?: string;

  @IsOptional()
  @IsEnum(FinancialDreGroup)
  dreGroup?: FinancialDreGroup;

  @IsOptional()
  @IsString()
  marketplaceAccountId?: string;

  @IsOptional()
  @IsEnum(Marketplace)
  marketplace?: Marketplace;

  @IsOptional()
  @IsEnum(FinancialEntryOrigin)
  origin?: FinancialEntryOrigin;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
