import {
  IsArray,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from "class-validator";
import { Type } from "class-transformer";

class BulkUpdateItemRow {
  @IsString()
  @IsNotEmpty()
  externalId: string;

  @IsString()
  @IsNotEmpty()
  marketplace: string;

  @IsString()
  @IsNotEmpty()
  marketplaceAccountId: string;

  @IsOptional()
  @IsString()
  externalVariationId?: string;

  /** Importação por planilha atualiza apenas custo; SKU não é aceito neste endpoint. */
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  cost?: number | null;
}

export class BulkUpdateItemsDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BulkUpdateItemRow)
  items: BulkUpdateItemRow[];
}
