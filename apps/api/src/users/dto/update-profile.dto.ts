import { IsOptional, IsString, MinLength, MaxLength } from "class-validator";

export class UpdateProfileDto {
  @IsString()
  @MinLength(2, { message: "Nome deve ter ao menos 2 caracteres" })
  @MaxLength(80, { message: "Nome deve ter no máximo 80 caracteres" })
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(32, { message: "Celular deve ter no máximo 32 caracteres" })
  phoneNumber?: string | null;
}
