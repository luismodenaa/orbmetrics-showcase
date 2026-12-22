import { IsEnum, IsOptional, IsString, Matches, MaxLength } from "class-validator";
import { Marketplace } from "@prisma/client";

export class FilterShippingCostSummaryDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  companyId?: string;

  @IsOptional()
  @IsEnum(Marketplace)
  marketplace?: Marketplace;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  marketplaceAccountId?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dateFrom?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dateTo?: string;
}
