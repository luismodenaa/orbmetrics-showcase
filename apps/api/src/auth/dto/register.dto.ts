import {
  IsEnum,
  IsEmail,
  IsOptional,
  IsString,
  IsBoolean,
  IsTimeZone,
  MaxLength,
  MinLength,
} from "class-validator";
import { BillingInterval, BillingPlan } from "@prisma/client";

export class RegisterDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name: string;

  @IsEmail()
  @MaxLength(255)
  email: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  phoneNumber?: string | null;

  @IsString()
  @IsOptional()
  @IsTimeZone({ message: "Fuso horário inválido" })
  @MaxLength(64)
  timezone?: string;

  @IsOptional()
  @IsEnum(BillingPlan)
  plan?: BillingPlan;

  @IsOptional()
  @IsEnum(BillingInterval)
  billingInterval?: BillingInterval;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  affiliateCode?: string;

  @IsOptional()
  @IsBoolean()
  rememberMe?: boolean;
}
