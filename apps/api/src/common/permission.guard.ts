import { Injectable, CanActivate, ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import {
  PERMISSIONS_KEY,
  type PermissionRequirement,
} from "./permissions.decorator";
import {
  hasScreenPermission,
  type RolePermissions,
} from "./permissions.types";

@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const user = context.switchToHttp().getRequest().user as {
      isMember: boolean;
      permissions: RolePermissions | null;
    };

    // Donos têm acesso total
    if (!user.isMember) return true;

    const required = this.reflector.getAllAndOverride<
      PermissionRequirement | PermissionRequirement[]
    >(
      PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );

    // Dentro de controllers protegidos por PermissionGuard, membros sem
    // metadata explicita nao devem herdar acesso por acidente.
    if (!required) return false;

    const requirements = Array.isArray(required) ? required : [required];
    return requirements.some((requirement) =>
      hasScreenPermission(
        user.permissions,
        requirement.screen,
        requirement.access,
      ),
    );
  }
}
