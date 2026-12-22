import {
  HttpException,
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from "@nestjs/common";
import type { Request } from "express";
import { Observable, throwError } from "rxjs";
import { catchError } from "rxjs/operators";
import { PosthogService } from "./posthog.service";

const MIN_STATUS_TO_CAPTURE = 500;

@Injectable()
export class PosthogExceptionInterceptor implements NestInterceptor {
  constructor(private readonly posthogService: PosthogService) {}

  intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): ReturnType<NestInterceptor["intercept"]> {
    if (!this.posthogService.getClient()) {
      return next.handle();
    }

    const request = context.switchToHttp().getRequest<Request>();
    const distinctId = resolveDistinctId(request);

    return next.handle().pipe(
      catchError((error: unknown) => {
        if (shouldCaptureException(error)) {
          this.posthogService.captureException(error, distinctId, {
            method: request.method,
            path: request.path,
            url: request.url,
            status_code: resolveStatusCode(error),
          });
        }
        return throwError(() => error);
      }),
    );
  }
}

function shouldCaptureException(error: unknown): boolean {
  if (error instanceof HttpException) {
    return error.getStatus() >= MIN_STATUS_TO_CAPTURE;
  }
  return true;
}

function resolveStatusCode(error: unknown): number | undefined {
  if (error instanceof HttpException) {
    return error.getStatus();
  }
  return undefined;
}

function resolveDistinctId(request: Request): string | undefined {
  const user = (request as Request & { user?: { id?: string } }).user;
  return typeof user?.id === "string" && user.id.trim() ? user.id : undefined;
}
