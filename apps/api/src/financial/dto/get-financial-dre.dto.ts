import { Transform } from "class-transformer";
import { IsDate, IsEnum, IsOptional, IsString, Matches } from "class-validator";
import { Marketplace } from "@prisma/client";
import { parseDateOnlyToUtcKey } from "./financial-date.transform";

export class GetFinancialDreDto {
  @IsOptional()
  @IsString()
  companyId?: string;

  @IsOptional()
  @IsEnum(Marketplace)
  marketplace?: Marketplace;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}$/)
  monthKey?: string;

  @IsOptional()
  @Transform(({ value }) => parseDateOnlyToUtcKey(value))
  @IsDate()
  periodStart?: Date;

  @IsOptional()
  @Transform(({ value }) => parseDateOnlyToUtcKey(value))
  @IsDate()
  periodEnd?: Date;

  @IsOptional()
  @IsString()
  marketplaceAccountId?: string;
}
