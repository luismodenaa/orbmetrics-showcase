import { Equals, IsString, Length, Matches } from "class-validator";

export const ACCOUNT_DELETION_CONFIRMATION = "EXCLUIR CONTA";

export class DeleteAccountDto {
  @IsString()
  @Length(6, 6, { message: "O código deve ter 6 dígitos" })
  @Matches(/^\d+$/, { message: "O código deve conter apenas números" })
  code: string;

  @IsString()
  @Equals(ACCOUNT_DELETION_CONFIRMATION, {
    message: `Digite ${ACCOUNT_DELETION_CONFIRMATION} para confirmar`,
  })
  confirmation: string;
}
