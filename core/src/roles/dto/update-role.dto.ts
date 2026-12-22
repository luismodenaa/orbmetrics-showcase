import { IsString, IsObject, IsOptional } from "class-validator";
import type { RolePermissions } from "../permissions.types";

export class UpdateRoleDto {
  @IsString()
  @IsOptional()
  name?: string;

  @IsObject()
  @IsOptional()
  permissions?: RolePermissions;
}
