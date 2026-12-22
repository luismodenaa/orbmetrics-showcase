import { IsNumber, IsOptional, Min } from "class-validator";

export class CampaignComposerConfigDto {
  @IsOptional()
  @IsNumber()
  @Min(0)
  bulkDiscountPercent?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  targetMarginPercent?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  marketplaceFeeRatePercent?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  accountTaxRatePercent?: number;
}
