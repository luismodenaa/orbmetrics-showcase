import { FinancialCategoryType } from "@prisma/client";
import { Transform } from "class-transformer";
import { IsBoolean, IsEnum, IsOptional } from "class-validator";

export class FilterFinancialCategoriesDto {
  @IsOptional()
  @IsEnum(FinancialCategoryType)
  type?: FinancialCategoryType;

  @IsOptional()
  @Transform(({ value }) => value === "true" || value === true)
  @IsBoolean()
  active?: boolean;
}
