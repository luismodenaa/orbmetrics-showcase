import { IsBoolean, IsEmail, IsOptional, MaxLength } from "class-validator";

export class EmailLoginDto {
  @IsEmail({}, { message: "E-mail inválido" })
  @MaxLength(255)
  email: string;

  @IsOptional()
  @IsBoolean()
  rememberMe?: boolean;
}
