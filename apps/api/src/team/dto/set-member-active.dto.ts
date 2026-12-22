import { IsBoolean } from "class-validator";

export class SetMemberActiveDto {
  @IsBoolean()
  isActive: boolean;
}
