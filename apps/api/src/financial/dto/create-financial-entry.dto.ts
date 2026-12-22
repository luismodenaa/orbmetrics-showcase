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
import { parseDateOnlyToUtcKey } from "./financial-date.transform";

export class CreateFinancialEntryDto {
  @IsOptional()
  @IsString()
  marketplaceAccountId?: string;

  @IsString()
  categoryId!: string;

  @IsEnum(FinancialEntryType)
  type!: FinancialEntryType;

  @Transform(({ value }) => parseDateOnlyToUtcKey(value))
  @IsDate()
  competenceDate!: Date;

  @IsOptional()
  @Transform(({ value }) => parseDateOnlyToUtcKey(value))
  @IsDate()
  cashDate?: Date;

  @IsOptional()
  @Transform(({ value }) => parseDateOnlyToUtcKey(value))
  @IsDate()
  dueDate?: Date;

  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  amount!: number;

  @IsEnum(FinancialEntryStatus)
  status!: FinancialEntryStatus;

  @IsOptional()
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  description?: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  notes?: string;
}
