import {
  ArrayMinSize,
  IsArray,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import { Type } from "class-transformer";
import { CampaignComposerConfigDto } from "./campaign-composer-config.dto";

class CreateCampaignItemDto {
  @IsString()
  @IsNotEmpty()
  mlItemId!: string;

  @IsNumber()
  @Min(0.01)
  dealPrice!: number;

  @IsOptional()
  @IsNumber()
  @Min(0.01)
  topDealPrice?: number;

  @IsOptional()
  @IsNumber()
  @Min(0.01)
  listingPrice?: number;
}

export class CreateCampaignDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name!: string;

  @IsString()
  @IsNotEmpty()
  @Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/, {
    message: "startDate deve estar no formato local: YYYY-MM-DDTHH:mm:ss",
  })
  startDate!: string;

  @IsString()
  @IsNotEmpty()
  @Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/, {
    message: "finishDate deve estar no formato local: YYYY-MM-DDTHH:mm:ss",
  })
  finishDate!: string;

  @IsArray()
  @ArrayMinSize(1, {
    message: "items deve conter ao menos um item",
  })
  @ValidateNested({ each: true })
  @Type(() => CreateCampaignItemDto)
  items!: CreateCampaignItemDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => CampaignComposerConfigDto)
  composerConfig?: CampaignComposerConfigDto;
}
