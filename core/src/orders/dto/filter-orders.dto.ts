import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from "class-validator";
import { Type } from "class-transformer";

export class FilterOrdersDto {
  @IsOptional()
  @IsString()
  companyId?: string;

  @IsOptional()
  @IsString()
  marketplace?: string;

  @IsOptional()
  @IsString()
  marketplaceAccountId?: string;

  accountIds?: string[];

  @IsOptional()
  @IsString()
  status?: string;

  /** Data inicial — YYYY-MM-DD no timezone do usuário */
  @IsOptional()
  @IsString()
  dateFrom?: string;

  /** Data final — YYYY-MM-DD no timezone do usuário */
  @IsOptional()
  @IsString()
  dateTo?: string;

  /** Busca por número do pedido, título, SKU ou MLB (externalId do item) */
  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsBoolean()
  missingCost?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Type(() => Number)
  page?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  @Type(() => Number)
  limit?: number;

  // Não exposto via query — preenchido pelo controller a partir do JWT
  timezone?: string;
}
