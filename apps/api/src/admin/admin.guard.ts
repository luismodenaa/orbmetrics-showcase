import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
} from "@nestjs/common";
import { SystemRole } from "@prisma/client";

@Injectable()
export class AdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context
      .switchToHttp()
      .getRequest<{ user?: { systemRole?: SystemRole } }>();
    if (!request.user || request.user.systemRole !== SystemRole.ADMIN) {
      throw new ForbiddenException("Acesso restrito a administradores");
    }
    return true;
  }
}
