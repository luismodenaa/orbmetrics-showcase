import { IsString, MaxLength, MinLength } from "class-validator";

export class LogoutSessionDto {
  @IsString()
  @MinLength(32)
  @MaxLength(256)
  refreshToken: string;
}
