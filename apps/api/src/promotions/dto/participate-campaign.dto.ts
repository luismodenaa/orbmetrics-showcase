import {
  ArrayMinSize,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Min,
  ValidateNested,
} from "class-validator";
import { Type } from "class-transformer";
import { CampaignComposerConfigDto } from "./campaign-composer-config.dto";

class ParticipateCampaignItemDto {
  @IsString()
  @IsNotEmpty()
  mlItemId!: string;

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
  @Min(0.01)
  listingPrice?: number;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  offerId?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  stock?: number;
}

export class ParticipateCampaignDto {
  @IsString()
  @IsNotEmpty()
  promotionType!: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  name?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/, {
    message: "startDate deve estar no formato local: YYYY-MM-DDTHH:mm:ss",
  })
  startDate?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/, {
    message: "finishDate deve estar no formato local: YYYY-MM-DDTHH:mm:ss",
  })
  finishDate?: string;

  @IsArray()
  @ArrayMinSize(1, {
    message: "items deve conter ao menos um item",
  })
  @ValidateNested({ each: true })
  @Type(() => ParticipateCampaignItemDto)
  items!: ParticipateCampaignItemDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => CampaignComposerConfigDto)
  composerConfig?: CampaignComposerConfigDto;
}
