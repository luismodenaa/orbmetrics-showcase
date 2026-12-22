import { IsOptional, IsString, Matches } from "class-validator";

export class RecomputeFinancialDreDto {
  @Matches(/^\d{4}-\d{2}$/)
  monthKey!: string;

  @IsOptional()
  @IsString()
  marketplaceAccountId?: string | null;
}
