import { Transform } from "class-transformer";
import { IsDate, IsOptional } from "class-validator";
import { parseDateOnlyToUtcKey } from "./financial-date.transform";

export class GenerateFinancialRecurrencesDto {
  @IsOptional()
  @Transform(({ value }) => parseDateOnlyToUtcKey(value))
  @IsDate()
  asOf?: Date;
}
