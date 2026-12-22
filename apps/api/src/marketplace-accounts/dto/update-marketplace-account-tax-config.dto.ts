import {
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from "class-validator";
import { TAX_REGIMES, type TaxRegime } from "@orbmetrics/core";

export class UpdateMarketplaceAccountTaxConfigDto {
  @IsIn(TAX_REGIMES)
  taxRegime!: TaxRegime;

  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  @Max(100)
  taxRatePercent!: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  taxConfigNotes?: string;

  @ValidateIf((o) => o.taxRegime === "LUCRO_PRESUMIDO" || o.taxRegime === "LUCRO_REAL")
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  @Max(100)
  taxIrpjPercent?: number;

  @ValidateIf((o) => o.taxRegime === "LUCRO_PRESUMIDO" || o.taxRegime === "LUCRO_REAL")
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  @Max(100)
  taxCsllPercent?: number;

  @ValidateIf((o) => o.taxRegime === "LUCRO_PRESUMIDO" || o.taxRegime === "LUCRO_REAL")
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  @Max(100)
  taxPisPercent?: number;

  @ValidateIf((o) => o.taxRegime === "LUCRO_PRESUMIDO" || o.taxRegime === "LUCRO_REAL")
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  @Max(100)
  taxCofinsPercent?: number;

  @ValidateIf((o) => o.taxRegime === "LUCRO_PRESUMIDO" || o.taxRegime === "LUCRO_REAL")
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  @Max(100)
  taxIcmsPercent?: number;

  @ValidateIf((o) => o.taxRegime === "LUCRO_PRESUMIDO" || o.taxRegime === "LUCRO_REAL")
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  @Max(100)
  taxIssPercent?: number;
}
