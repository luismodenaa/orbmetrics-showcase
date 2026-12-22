import { Type } from "class-transformer";
import { Marketplace, PromotionMutationItemStatus } from "@prisma/client";
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from "class-validator";

export class FilterPromotionMutationsDto {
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
  @IsString()
  accountId?: string;
}

export class PromotionMutationDetailQueryDto extends FilterPromotionMutationsDto {
  @IsOptional()
  @IsEnum(PromotionMutationItemStatus)
  itemStatus?: PromotionMutationItemStatus;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 50;
}
