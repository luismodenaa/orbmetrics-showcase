import { IsNumber, IsOptional, Min } from "class-validator";

export class UpdateItemCostDto {
  @IsOptional()
  @IsNumber()
  @Min(0)
  cost?: number | null;
}
