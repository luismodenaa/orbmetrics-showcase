import { Injectable, CanActivate, ExecutionContext } from "@nestjs/common";

/**
 * Bloqueia acesso de funcionários (Members).
 * Aplique em controllers ou rotas exclusivas do dono: equipe, funções, marketplaces.
 */
@Injectable()
export class OwnerGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const user = context.switchToHttp().getRequest().user as {
      isMember: boolean;
    };
    return !user.isMember;
  }
}
