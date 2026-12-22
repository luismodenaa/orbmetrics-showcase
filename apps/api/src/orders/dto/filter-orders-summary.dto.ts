import { IsEnum, IsOptional, IsString, Matches } from "class-validator";
import { Marketplace } from "@prisma/client";

export class FilterOrdersSummaryDto {
  @IsOptional()
  @IsString()
  companyId?: string;

  @IsOptional()
  @IsEnum(Marketplace)
  marketplace?: Marketplace;

  @IsOptional()
  @IsString()
  marketplaceAccountId?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dateFrom?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dateTo?: string;

  timezone?: string;
}
