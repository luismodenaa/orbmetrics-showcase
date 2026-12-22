import { IsBoolean, IsInt, IsOptional, IsString, MaxLength, Min, MinLength } from "class-validator";

export class AdminReplyDto {
  @IsString()
  @MinLength(1)
  @MaxLength(5000)
  body: string;

  @IsBoolean()
  @IsOptional()
  visibleToUser?: boolean;

  @IsInt()
  @Min(0)
  @IsOptional()
  allowedUserMessages?: number;
}
