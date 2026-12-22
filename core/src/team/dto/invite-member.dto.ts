import { IsEmail, IsString, IsNotEmpty } from "class-validator";

export class InviteMemberDto {
  @IsEmail()
  email: string;

  @IsString()
  @IsNotEmpty()
  roleId: string;
}
