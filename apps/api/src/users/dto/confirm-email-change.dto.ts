import { IsString, Length } from "class-validator";

export class ConfirmEmailChangeDto {
  @IsString()
  @Length(6, 6, { message: "Código deve ter 6 dígitos" })
  code: string;
}
