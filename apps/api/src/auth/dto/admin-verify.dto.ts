import { IsString, Length, MaxLength, Matches } from "class-validator";

export class AdminVerifyDto {
  @IsString()
  @MaxLength(128)
  attemptToken: string;

  @IsString()
  @Length(6, 6)
  @Matches(/^\d+$/)
  code: string;
}
