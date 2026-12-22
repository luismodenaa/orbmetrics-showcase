import { Marketplace } from "@prisma/client";
import { IsEnum, IsIn, IsOptional, IsString, Matches } from "class-validator";

const PROMOTION_PERIODS = ["1d", "yesterday", "7d", "14d", "30d"] as const;

export class FilterPromotionsDto {
  @IsOptional()
  @IsString()
  companyId?: string;

  @IsOptional()
  @IsEnum(Marketplace)
  marketplace?: Marketplace;

  @IsOptional()
  @IsString()
  marketplaceAccountId?: string;

  /** Alias legado mantido para telas de detalhe e links já compartilhados. */
  @IsOptional()
  @IsString()
  accountId?: string;

  @IsOptional()
  @IsIn(PROMOTION_PERIODS)
  period?: (typeof PROMOTION_PERIODS)[number];

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dateFrom?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dateTo?: string;
}
