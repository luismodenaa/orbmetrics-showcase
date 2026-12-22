import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from "class-validator";
import { Transform, Type } from "class-transformer";

export class FilterItemsDto {
  @IsOptional()
  @IsString()
  companyId?: string;

  /** Busca unificada por título, SKU ou MLB (externalId). */
  @IsOptional()
  @IsString()
  search?: string;

  /** @deprecated Use search — mantido para links antigos. */
  @IsOptional()
  @IsString()
  name?: string;

  /** @deprecated Use search — mantido para links antigos. */
  @IsOptional()
  @IsString()
  sku?: string;

  // ── Filtros de custo ──────────────────────────────────────────────────────

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  minCost?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  maxCost?: number;

  // ── Filtros de ausência ───────────────────────────────────────────────────

  @IsOptional()
  @Transform(({ value }) => value === "true" || value === true)
  @IsBoolean()
  noCost?: boolean;

  @IsOptional()
  @IsString()
  marketplace?: string;

  @IsOptional()
  @IsString()
  marketplaceAccountId?: string;

  /** `active` | `paused` na vitrine; `all` = sem filtro por status. */
  @IsOptional()
  @IsIn(["active", "paused", "all"])
  listingStatus?: "active" | "paused" | "all";

  // ── Paginação ─────────────────────────────────────────────────────────────

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  limit?: number;
}
