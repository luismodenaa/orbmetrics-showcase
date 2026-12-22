import { Type } from "class-transformer";
import {
  IsArray,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from "class-validator";

class UpdateItemVariationCostRowDto {
  @IsString()
  @IsNotEmpty()
  externalVariationId: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  cost?: number | null;
}

export class UpdateItemVariationCostsDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => UpdateItemVariationCostRowDto)
  variations: UpdateItemVariationCostRowDto[];
}
