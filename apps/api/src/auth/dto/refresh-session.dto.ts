import { IsString, MaxLength, MinLength } from "class-validator";

export class RefreshSessionDto {
  @IsString()
  @MinLength(32)
  @MaxLength(256)
  refreshToken: string;

  @IsString()
  @MinLength(32)
  @MaxLength(128)
  sessionBinding: string;
}
