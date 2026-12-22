import { Type } from "class-transformer";
import {
  IsEnum,
  IsInt,
  IsIn,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Matches,
  Min,
} from "class-validator";
import {
  BillingInterval,
  BillingPlan,
  SubscriptionStatus,
} from "@prisma/client";
import { ADMIN_CAKTO_WEBHOOK_FILTERS, type AdminCaktoWebhookQuery } from "@orbmetrics/core";

export class AdminBillingQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 25;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  search?: string;

  @IsOptional()
  @IsEnum(SubscriptionStatus)
  status?: SubscriptionStatus;

  @IsOptional()
  @IsEnum(BillingPlan)
  plan?: BillingPlan;

  @IsOptional()
  @IsEnum(BillingInterval)
  billingInterval?: BillingInterval;

  @IsOptional()
  @IsIn(["MANUAL", "FREE"])
  accessSource?: "MANUAL" | "FREE";
}

export class AdminCaktoWebhookQueryDto implements AdminCaktoWebhookQuery {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @IsOptional()
  @IsIn(ADMIN_CAKTO_WEBHOOK_FILTERS)
  status: AdminCaktoWebhookQuery["status"] = "incidents";

  @IsOptional()
  @IsString()
  @MaxLength(128)
  @Matches(/^[a-zA-Z0-9_-]+$/)
  reference?: string;
}
