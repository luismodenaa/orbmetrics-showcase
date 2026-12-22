import {
  ArrayMaxSize,
  ArrayMinSize,
  Equals,
  IsArray,
  IsInt,
  IsString,
  Length,
  Matches,
  Max,
  Min,
} from "class-validator";

const ACCOUNT_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

export class CreateMcpConnectionDto {
  @IsString()
  @Length(1, 80)
  @Matches(/^[^\u0000-\u001f\u007f]+$/, { message: "name contém caracteres inválidos" })
  name: string;

  @IsInt()
  @Min(1)
  @Max(90)
  expiresInDays: number;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @Matches(ACCOUNT_ID_PATTERN, { each: true })
  accountIds: string[];

  @Equals(true, { message: "consent deve ser true" })
  consent: boolean;
}
