import { Transform, Type } from "class-transformer";
import {
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
} from "class-validator";

export class ShopeeAdsAccountQueryDto {
  @IsString()
  @IsNotEmpty()
  marketplaceAccountId!: string;
}

export class ShopeeAdsKeywordQueryDto extends ShopeeAdsAccountQueryDto {
  @IsString()
  @IsNotEmpty()
  itemId!: string;

  @IsOptional()
  @IsString()
  inputKeyword?: string;
}

export class ShopeeAdsRoiQueryDto extends ShopeeAdsAccountQueryDto {
  @IsString()
  @IsNotEmpty()
  itemId!: string;

  @IsString()
  @IsNotEmpty()
  referenceId!: string;
}

export class ShopeeAdsDeletedItemsQueryDto extends ShopeeAdsAccountQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class ShopeeAdsBudgetQueryDto extends ShopeeAdsRoiQueryDto {
  @IsString()
  @IsNotEmpty()
  biddingMethod!: string;

  @IsString()
  @IsNotEmpty()
  campaignPlacement!: string;

  @IsString()
  @IsNotEmpty()
  productSelection!: string;

  @IsOptional()
  @Transform(({ value }) =>
    typeof value === "string"
      ? value
          .split(",")
          .map((entry) => entry.trim())
          .filter(Boolean)
      : value,
  )
  @IsArray()
  @IsString({ each: true })
  discoveryAdsLocationNames?: string[];

  @IsOptional()
  @Transform(({ value }) => value === true || value === "true")
  @IsBoolean()
  enhancedCpc?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  roasTarget?: number;
}
