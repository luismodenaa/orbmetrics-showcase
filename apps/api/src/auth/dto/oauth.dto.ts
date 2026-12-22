import { MetaAttributionDto } from "./meta-attribution.dto";
import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  Length,
  Matches,
  IsTimeZone,
} from "class-validator";
import { BillingInterval, BillingPlan } from "@prisma/client";

export enum OAuthIntent {
  LOGIN = "login",
  REGISTER = "register",
}

export class StartOAuthDto {
  @IsString()
  @MinLength(32)
  @MaxLength(128)
  browserBinding: string;

  @IsOptional()
  @IsBoolean()
  rememberMe?: boolean;

  @IsOptional()
  @IsEnum(OAuthIntent)
  intent?: OAuthIntent;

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
  @IsTimeZone({ message: "Fuso horário inválido" })
  @MaxLength(64)
  timezone?: string;
}

export class CompleteOAuthDto extends MetaAttributionDto {
  @IsString()
  @MinLength(32)
  @MaxLength(128)
  registrationToken: string;

  @IsString()
  @MinLength(32)
  @MaxLength(128)
  sessionBinding: string;

  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  phoneNumber?: string | null;

  @IsOptional()
  @IsString()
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
}

export class OAuthPendingDto {
  @IsString()
  @MinLength(32)
  @MaxLength(128)
  registrationToken: string;
}

export class OAuthCallbackDto {
  @IsString()
  @MinLength(16)
  @MaxLength(2_048)
  code: string;

  @IsString()
  @MinLength(32)
  @MaxLength(128)
  state: string;

  @IsString()
  @MinLength(32)
  @MaxLength(128)
  browserBinding: string;

  @IsOptional()
  @IsString()
  @MaxLength(4_096)
  appleUser?: string;
}

export class StartOAuthLinkDto {
  @IsString()
  @MinLength(32)
  @MaxLength(128)
  registrationToken: string;

  @IsEmail({}, { message: "E-mail inválido" })
  @MaxLength(255)
  email: string;
}

export class VerifyOAuthLinkDto {
  @IsString()
  @MinLength(32)
  @MaxLength(128)
  linkToken: string;

  @IsString()
  @Length(6, 6)
  @Matches(/^\d+$/)
  code: string;

  @IsString()
  @MinLength(32)
  @MaxLength(128)
  sessionBinding: string;
}
