import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from "class-validator";
import { Transform, Type } from "class-transformer";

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

  /** Busca por número do pedido (externalId) */
  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @Transform(({ value }) => {
    if (value === true || value === "true") return true;
    if (value === false || value === "false") return false;
    return value;
  })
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
