import { MetaAttributionDto } from "./meta-attribution.dto";
import { IsString, Length, Matches, MaxLength, MinLength } from "class-validator";

export class VerifyLoginDto extends MetaAttributionDto {
  @IsString()
  @MinLength(32)
  @MaxLength(128)
  attemptToken: string;

  @IsString()
  @Length(6, 6, { message: "Código deve ter exatamente 6 dígitos" })
  @Matches(/^\d+$/, { message: "Código deve conter apenas números" })
  code: string;

  @IsString()
  @MinLength(32)
  @MaxLength(128)
  sessionBinding: string;
}
