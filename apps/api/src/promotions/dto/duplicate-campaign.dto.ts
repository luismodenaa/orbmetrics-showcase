import {
  ArrayMinSize,
  IsString,
  IsNotEmpty,
  IsArray,
  ValidateNested,
  IsNumber,
  IsOptional,
  Min,
} from "class-validator";
import { Type } from "class-transformer";
import { CampaignComposerConfigDto } from "./campaign-composer-config.dto";

class DuplicateItemDto {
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

  @IsArray()
  @ArrayMinSize(1, {
    message: "items deve conter ao menos um item",
  })
  @ValidateNested({ each: true })
  @Type(() => DuplicateItemDto)
  items!: DuplicateItemDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => CampaignComposerConfigDto)
  composerConfig?: CampaignComposerConfigDto;
}
