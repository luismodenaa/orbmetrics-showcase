import { Type } from "class-transformer";
import {
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateNested,
} from "class-validator";
import { CookieConsentAction } from "@prisma/client";
import { CookieConsentCategoriesDto } from "./cookie-consent-categories.dto";

export class UpsertCookieConsentDto {
  @IsString()
  @MinLength(16)
  @MaxLength(128)
  subjectId: string;

  @IsIn([CookieConsentAction.ACCEPT_ALL, CookieConsentAction.REJECT_NON_ESSENTIAL, CookieConsentAction.SAVE_CUSTOM, CookieConsentAction.REVOKE])
  action: CookieConsentAction;

  @IsOptional()
  @ValidateNested()
  @Type(() => CookieConsentCategoriesDto)
  categories?: CookieConsentCategoriesDto;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  policyVersion?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  bannerVersion?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2048)
  pagePath?: string;
}
