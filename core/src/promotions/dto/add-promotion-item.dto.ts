import { IsString, IsNotEmpty, IsNumber, IsOptional, Min } from "class-validator";

export class AddPromotionItemDto {
  @IsString()
  @IsNotEmpty()
  promotionId!: string;

  @IsString()
  @IsNotEmpty()
  promotionType!: string;

  @IsNumber()
  @Min(0.01)
  dealPrice!: number;

  @IsOptional()
  @IsNumber()
  @Min(0.01)
  topDealPrice?: number;

  /** Obrigatório apenas para LIGHTNING */
  @IsOptional()
  @IsNumber()
  @Min(1)
  stock?: number;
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
  removeLoyalty?: boolean;
}

export class DuplicateCampaignDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsString()
  @IsNotEmpty()
  startDate!: string;

  @IsString()
  @IsNotEmpty()
  finishDate!: string;

  items!: Array<{
    mlItemId: string;
    dealPrice: number;
    topDealPrice?: number;
    listingPrice?: number;
  }>;
}
