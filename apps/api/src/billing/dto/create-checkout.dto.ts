import { BillingInterval, BillingPlan } from "@prisma/client";
import { IsEnum, IsOptional } from "class-validator";

export class CreateCheckoutDto {
  @IsOptional()
  @IsEnum(BillingPlan)
  plan?: BillingPlan;

  @IsOptional()
  @IsEnum(BillingInterval)
  billingInterval?: BillingInterval;
}
