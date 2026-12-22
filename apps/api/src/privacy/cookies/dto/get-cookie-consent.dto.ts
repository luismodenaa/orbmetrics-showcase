import { IsString, MaxLength, MinLength } from "class-validator";

export class GetCookieConsentDto {
  @IsString()
  @MinLength(16)
  @MaxLength(128)
  subjectId: string;
}
