import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from "@nestjs/common";

/**
 * MCP connections are personal user actions: support_access and admin_access
 * tokens must never create, list or revoke them.
 */
@Injectable()
export class UserAccessOnlyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const user = context.switchToHttp().getRequest().user as { authPurpose?: string } | undefined;
    if (user?.authPurpose !== "user_access") {
      throw new ForbiddenException({
        message: "Ação disponível somente em sessão de usuário",
        code: "MCP_USER_SESSION_REQUIRED",
      });
    }
    return true;
  }
}
