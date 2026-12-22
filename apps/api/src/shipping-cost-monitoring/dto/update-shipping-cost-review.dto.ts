import { IsEnum } from "class-validator";
import { ShippingCostReviewStatus } from "@prisma/client";

export class UpdateShippingCostReviewDto {
  @IsEnum(ShippingCostReviewStatus)
  reviewStatus!: ShippingCostReviewStatus;
}
