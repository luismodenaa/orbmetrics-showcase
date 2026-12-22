import {
  IsBoolean,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from "class-validator";

export class AddPromotionItemDto {
  @IsString()
  @IsNotEmpty()
  promotionId!: string;

  @IsString()
  @IsNotEmpty()
  promotionType!: string;

  @IsOptional()
  @IsNumber()
  @Min(0.01)
  dealPrice?: number;

  @IsOptional()
  @IsNumber()
  @Min(0.01)
  topDealPrice?: number;

  @IsOptional()
  @IsNumber()
  @Min(1)
  stock?: number;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  offerId?: string;
}

export class UpdatePromotionItemDto {
  @IsString()
  @IsNotEmpty()
  promotionId!: string;

  @IsString()
  @IsNotEmpty()
  promotionType!: string;

  @IsOptional()
  @IsNumber()
  @Min(0.01)
  dealPrice?: number;

  @IsOptional()
  @IsNumber()
  @Min(0.01)
  topDealPrice?: number;

  @IsOptional()
  @IsBoolean()
  removeLoyalty?: boolean;

  @IsOptional()
  @IsNumber()
  @Min(1)
  stock?: number;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  offerId?: string;
}
