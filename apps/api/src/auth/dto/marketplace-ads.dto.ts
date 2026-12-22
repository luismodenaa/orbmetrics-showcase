import { IsNotEmpty, IsString } from "class-validator";

export class MarketplaceAdsAccountDto {
  @IsString()
  @IsNotEmpty()
  marketplaceAccountId!: string;
}
