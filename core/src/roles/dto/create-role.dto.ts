import { IsString, IsNotEmpty, IsObject } from "class-validator";
import type { RolePermissions } from "../permissions.types";

export class CreateRoleDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsObject()
  permissions: RolePermissions;
}
