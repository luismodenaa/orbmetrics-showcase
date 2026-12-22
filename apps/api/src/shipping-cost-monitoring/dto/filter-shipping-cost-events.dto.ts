import { Type } from "class-transformer";
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from "class-validator";
import {
  Marketplace,
  ShippingCostChangeDirection,
  ShippingCostReviewStatus,
  ShippingCostSystemStatus,
} from "@prisma/client";

export class FilterShippingCostEventsDto {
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

  @IsOptional()
  @IsEnum(ShippingCostSystemStatus)
  systemStatus?: ShippingCostSystemStatus;

  @IsOptional()
  @IsEnum(ShippingCostChangeDirection)
  direction?: ShippingCostChangeDirection;

  @IsOptional()
  @IsEnum(ShippingCostReviewStatus)
  reviewStatus?: ShippingCostReviewStatus;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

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
  pageSize = 25;
}
