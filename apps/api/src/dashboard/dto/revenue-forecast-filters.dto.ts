import { Marketplace } from "@prisma/client";
import { IsEnum, IsOptional, IsString } from "class-validator";

export class RevenueForecastFiltersDto {
  @IsOptional()
  @IsString()
  companyId?: string;

  @IsOptional()
  @IsEnum(Marketplace)
  marketplace?: Marketplace;

  @IsOptional()
  @IsString()
  marketplaceAccountId?: string;
}
