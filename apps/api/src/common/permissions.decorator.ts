import { SetMetadata } from "@nestjs/common";
import type { PermissionScreen, ScreenAccess } from "./permissions.types";

export type PermissionRequirement = {
  screen: PermissionScreen;
  access: ScreenAccess;
};

export const PERMISSIONS_KEY = "permissions";
export const SKIP_PERMISSIONS_KEY = "skipPermissions";

export const Permissions = (
  requirement: PermissionRequirement | PermissionRequirement[],
) =>
  SetMetadata(PERMISSIONS_KEY, requirement);

export const SkipPermissions = () => SetMetadata(SKIP_PERMISSIONS_KEY, true);
