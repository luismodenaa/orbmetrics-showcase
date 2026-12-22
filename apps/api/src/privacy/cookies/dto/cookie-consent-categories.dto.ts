import { IsBoolean, IsOptional } from "class-validator";

export class CookieConsentCategoriesDto {
  @IsOptional()
  @IsBoolean()
  analytics?: boolean;

  @IsOptional()
  @IsBoolean()
  marketing?: boolean;

  @IsOptional()
  @IsBoolean()
  preferences?: boolean;
}
