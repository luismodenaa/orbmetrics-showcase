import {
  CallHandler,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NestInterceptor,
} from "@nestjs/common";
import type { Request } from "express";
import type { Observable } from "rxjs";

const READ_ONLY_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

type AuthenticatedRequest = Request & {
  user?: {
    authPurpose?: string;
  };
};

@Injectable()
export class SupportAccessReadonlyInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== "http") {
      return next.handle();
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (
      request.user?.authPurpose === "support_access" &&
      !READ_ONLY_METHODS.has(request.method)
    ) {
      throw new ForbiddenException("O modo suporte permite somente leitura");
    }

    return next.handle();
  }
}
