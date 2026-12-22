import {
  FinancialEntryType,
  FinancialRecurrenceFrequency,
} from "@prisma/client";
import { Transform, Type } from "class-transformer";
import {
  IsBoolean,
  IsDate,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Max,
  Min,
  MinLength,
} from "class-validator";
import { parseDateOnlyToUtcKey, parseNullableDateOnlyToUtcKey } from "./financial-date.transform";

export class CreateFinancialRecurrenceDto {
  @IsOptional()
  @IsString()
  marketplaceAccountId?: string;

  @IsString()
  categoryId!: string;

  @IsEnum(FinancialEntryType)
  type!: FinancialEntryType;

  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  amount!: number;

  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  description!: string;

  @IsOptional()
  @IsEnum(FinancialRecurrenceFrequency)
  frequency?: FinancialRecurrenceFrequency;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(31)
  dayOfMonth!: number;

  @Transform(({ value }) => parseDateOnlyToUtcKey(value))
  @IsDate()
  startDate!: Date;

  @IsOptional()
  @Transform(({ value }) => parseNullableDateOnlyToUtcKey(value))
  @IsDate()
  endDate?: Date | null;

  @IsOptional()
  @Transform(({ value }) => parseDateOnlyToUtcKey(value))
  @IsDate()
  nextRunAt?: Date;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}
