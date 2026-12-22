import { IsEnum, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from "class-validator";
import { Type } from "class-transformer";

export enum ItemDiagnosticFilter {
  ALL = "all",
  VISITS_WITHOUT_SALES = "visits_without_sales",
  ZERO_VISITS_ZERO_SALES = "zero_visits_zero_sales",
  LOW_CONVERSION = "low_conversion",
  LOW_TRAFFIC_HIGH_CONVERSION = "low_traffic_high_conversion",
  INSUFFICIENT_DATA = "insufficient_data",
  WITH_SALES = "with_sales",
}

export class FilterItemDiagnosticsDto {
  @IsOptional()
  @IsString()
  companyId?: string;

  @IsOptional()
  @IsString()
  marketplaceAccountId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @IsOptional()
  @IsIn(["1d", "yesterday", "7d", "14d", "30d"])
  period?: "1d" | "yesterday" | "7d" | "14d" | "30d";

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dateFrom?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dateTo?: string;

  @IsOptional()
  @IsEnum(ItemDiagnosticFilter)
  diagnostic?: ItemDiagnosticFilter;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}
