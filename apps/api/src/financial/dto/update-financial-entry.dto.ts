import { FinancialEntryStatus, FinancialEntryType } from "@prisma/client";
import { Transform, Type } from "class-transformer";
import {
  IsEnum,
  IsDate,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";
import {
  parseDateOnlyToUtcKey,
  parseNullableDateOnlyToUtcKey,
} from "./financial-date.transform";

export class UpdateFinancialEntryDto {
  @IsOptional()
  @IsString()
  marketplaceAccountId?: string | null;

  @IsOptional()
  @IsString()
  categoryId?: string;

  @IsOptional()
  @IsEnum(FinancialEntryType)
  type?: FinancialEntryType;

  @IsOptional()
  @Transform(({ value }) => parseDateOnlyToUtcKey(value))
  @IsDate()
  competenceDate?: Date;

  @IsOptional()
  @Transform(({ value }) => parseNullableDateOnlyToUtcKey(value))
  @IsDate()
  cashDate?: Date | null;

  @IsOptional()
  @Transform(({ value }) => parseNullableDateOnlyToUtcKey(value))
  @IsDate()
  dueDate?: Date | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  amount?: number;

  @IsOptional()
  @IsEnum(FinancialEntryStatus)
  status?: FinancialEntryStatus;

  @IsOptional()
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  description?: string | null;

  @IsOptional()
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  notes?: string | null;
}
