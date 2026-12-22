import { Marketplace } from "@prisma/client";
import { Transform } from "class-transformer";
import { IsDate, IsEnum, IsOptional, IsString } from "class-validator";
import { parseDateOnlyToUtcKey } from "./financial-date.transform";

export class GetFinancialOverviewDto {
  @IsOptional()
  @IsString()
  companyId?: string;

  @IsOptional()
  @IsEnum(Marketplace)
  marketplace?: Marketplace;

  @IsOptional()
  @IsString()
  marketplaceAccountId?: string;

  @Transform(({ value }) => parseDateOnlyToUtcKey(value))
  @IsDate()
  periodStart!: Date;

  @Transform(({ value }) => parseDateOnlyToUtcKey(value))
  @IsDate()
  periodEnd!: Date;
}
