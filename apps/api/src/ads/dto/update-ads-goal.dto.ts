import { Transform } from "class-transformer";
import {
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from "class-validator";

function nullableNumber(value: unknown): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  return Number(value);
}

class UpdateAdsMediaGoalDto {
  @IsString()
  marketplaceAccountId!: string;

  @Transform(({ value }) => nullableNumber(value))
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsNumber()
  @Min(0.01)
  @Max(1000)
  @IsOptional()
  acosTarget?: number | null;

  @Transform(({ value }) => nullableNumber(value))
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsNumber()
  @Min(0.01)
  @Max(1000)
  @IsOptional()
  roasTarget?: number | null;
}

export class UpdateAdsAccountGoalDto extends UpdateAdsMediaGoalDto {
  @Transform(({ value }) => nullableNumber(value))
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsNumber()
  @Min(0.01)
  @Max(1000)
  @IsOptional()
  tacosTarget?: number | null;
}

export class UpdateAdsCampaignGoalDto extends UpdateAdsMediaGoalDto {
  @IsOptional()
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(180)
  campaignName?: string;
}
