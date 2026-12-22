import {
  IsBoolean,
  IsEmail,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from "class-validator";

export class CreateAffiliateCodeDto {
  @IsString()
  @MinLength(2)
  @MaxLength(64)
  code: string;

  @IsEmail()
  @MaxLength(255)
  affiliateEmail: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  caktoAffiliateCode?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class UpdateAffiliateCodeDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(64)
  code?: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(255)
  affiliateEmail?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  caktoAffiliateCode?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}
