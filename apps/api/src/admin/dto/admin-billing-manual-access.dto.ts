import { BillingPlan } from "@prisma/client";
import {
  IsEnum,
  IsIn,
  IsISO8601,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
} from "class-validator";

export class AdminBillingManualAccessDto {
  @IsEnum(BillingPlan)
  plan!: BillingPlan;

  @IsIn(["FIXED", "PERMANENT"])
  mode!: "FIXED" | "PERMANENT";

  @ValidateIf((value: AdminBillingManualAccessDto) => value.mode === "FIXED")
  @IsISO8601({ strict: true })
  endsAt?: string;

  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

export class AdminBillingManualAccessRevokeDto {
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}
