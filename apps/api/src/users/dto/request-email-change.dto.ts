import { IsEmail, MaxLength } from "class-validator";

export class RequestEmailChangeDto {
  @IsEmail({}, { message: "E-mail inválido" })
  @MaxLength(255)
  newEmail: string;
}
