import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from "@nestjs/common";
import {
  AuditEventDispatcherService,
  sanitizeObservabilityText,
} from "@orbmetrics/core";
import { randomUUID } from "node:crypto";
import type { Request, Response } from "express";
import {
  Observable,
  catchError,
  concatMap,
  from,
  map,
  mergeMap,
  switchMap,
  throwError,
} from "rxjs";

type AdminRequestUser = {
  id?: string;
  systemRole?: string;
};

type AdminRequest = Request & {
  user?: AdminRequestUser;
  route?: { path?: string };
};

@Injectable()
export class AdminAuditInterceptor implements NestInterceptor {
  constructor(private readonly auditDispatcher: AuditEventDispatcherService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== "http") return next.handle();

    const request = context.switchToHttp().getRequest<AdminRequest>();
    const response = context.switchToHttp().getResponse<Response>();
    if (
      ["GET", "HEAD", "OPTIONS"].includes(request.method) ||
      !request.originalUrl.startsWith("/admin")
    ) {
      return next.handle();
    }

    const descriptor = this.describeRequest(request);
    const startedAt = Date.now();
    const operationId = randomUUID();
    const requestedChange = pickSafeRequestedChange(request.body);
    const baseEvent = {
      operationId,
      actor: {
        type: "admin" as const,
        userId: request.user?.id ?? null,
        role: request.user?.systemRole ?? null,
      },
      action: descriptor.action,
      targetType: descriptor.targetType,
      targetId: descriptor.targetId,
      requestId: this.header(request, "x-request-id"),
      traceId: this.traceId(request),
      source: "admin-api",
      requestedChange,
      metadata: {
        method: request.method,
        route: descriptor.route,
        parameterNames: Object.keys(request.params ?? {}),
        bodyFields: isRecord(request.body) ? Object.keys(request.body) : [],
      },
    };

    return from(
      this.auditDispatcher.dispatchSafe({
        ...baseEvent,
        sequence: 1,
        outcome: "attempted",
      }),
    ).pipe(
      switchMap(() => next.handle()),
      concatMap((value) =>
        from(
          this.auditDispatcher.dispatchSafe({
            ...baseEvent,
            sequence: 2,
            outcome: "succeeded",
            metadata: {
              ...baseEvent.metadata,
              statusCode: response.statusCode,
              durationMs: Date.now() - startedAt,
            },
          }),
        ).pipe(map(() => value)),
      ),
      catchError((error: unknown) =>
        from(
          this.auditDispatcher.dispatchSafe({
            ...baseEvent,
            sequence: 2,
            outcome: "failed",
            reason: sanitizeObservabilityText(
              error instanceof Error ? error.message : String(error),
              2_000,
            ),
            metadata: {
              ...baseEvent.metadata,
              statusCode: response.statusCode,
              durationMs: Date.now() - startedAt,
              errorType: error instanceof Error ? error.name : typeof error,
            },
          }),
        ).pipe(mergeMap(() => throwError(() => error))),
      ),
    );
  }

  private describeRequest(request: AdminRequest): {
    action: string;
    targetType: string;
    targetId: string | null;
    route: string;
  } {
    const routePath = request.route?.path ?? request.path;
    const rawRoute = routePath.startsWith("/admin")
      ? routePath
      : `${request.baseUrl || "/admin"}${routePath}`;
    const route = sanitizeObservabilityText(rawRoute, 300);
    const segments = route.split("/").filter(Boolean);
    const adminIndex = segments.indexOf("admin");
    const targetType = segments[adminIndex + 1] ?? "admin";
    const params = request.params ?? {};
    const targetId =
      params.id ?? params.name ?? params.queue ?? Object.values(params)[0] ?? null;

    return {
      action: `${request.method.toLowerCase()} ${route}`,
      targetType,
      targetId:
        typeof targetId === "string"
          ? sanitizeObservabilityText(targetId, 500)
          : null,
      route,
    };
  }

  private header(request: AdminRequest, name: string): string | null {
    const value = request.headers[name];
    return typeof value === "string"
      ? sanitizeObservabilityText(value, 200)
      : null;
  }

  private traceId(request: AdminRequest): string | null {
    const sentryTrace = this.header(request, "sentry-trace");
    return sentryTrace?.split("-")[0] ?? null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function pickSafeRequestedChange(
  value: unknown,
): Record<string, unknown> | undefined {
  if (!isRecord(value)) return undefined;
  const allowedKeys = [
    "concurrency",
    "patterns",
    "enabled",
    "ids",
    "dateFrom",
    "dateTo",
    "marketplaceAccountId",
    "plan",
    "mode",
    "endsAt",
    "reason",
  ] as const;
  const entries = allowedKeys.flatMap((key) => {
    const entry = value[key];
    if (entry === undefined) return [];
    if (Array.isArray(entry)) return [[key, entry.slice(0, 100)]];
    if (["string", "number", "boolean"].includes(typeof entry)) {
      return [[key, entry]];
    }
    return [];
  });
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}
