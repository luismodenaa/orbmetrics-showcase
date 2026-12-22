import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpStatus,
  Logger,
} from "@nestjs/common";
import * as Sentry from "@sentry/nestjs";
import type { Request, Response } from "express";
import { emitPosthogLog, POSTHOG_API_EVENTS } from "@orbmetrics/core";

interface HttpExceptionLike {
  name?: string;
  getStatus: () => number;
  getResponse: () => unknown;
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    if (response.headersSent) {
      return;
    }

    const httpException = toHttpExceptionLike(exception);
    if (httpException) {
      const status = normalizeStatus(httpException.getStatus());
      response.status(status).json(
        normalizeHttpBody(
          httpException.getResponse(),
          status,
          httpException.name,
        ),
      );
      return;
    }

    const request = ctx.getRequest<Request>();
    const message =
      exception instanceof Error ? exception.message : String(exception);
    const stack = exception instanceof Error ? exception.stack : undefined;

    Sentry.captureException(exception);
    emitPosthogLog({
      loggerName: "orbmetrics.api",
      eventName: POSTHOG_API_EVENTS.apiUnexpectedError,
      severity: "error",
      body: "Erro inesperado na API",
      attributes: {
        event: POSTHOG_API_EVENTS.apiUnexpectedError,
        method: request.method,
        path: request.path,
        url: request.url,
        statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
        error_type: exception instanceof Error ? exception.name : typeof exception,
      },
      exception,
    });
    this.logger.error(
      `Erro inesperado em ${request.method} ${request.url}: ${message}`,
      stack,
    );

    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      message: "Internal Server Error",
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
    });
  }
}

function toHttpExceptionLike(exception: unknown): HttpExceptionLike | null {
  if (!exception || typeof exception !== "object") {
    return null;
  }

  const candidate = exception as Partial<HttpExceptionLike>;
  if (
    typeof candidate.getStatus !== "function" ||
    typeof candidate.getResponse !== "function"
  ) {
    return null;
  }

  return candidate as HttpExceptionLike;
}

function normalizeStatus(status: number): number {
  if (Number.isInteger(status) && status >= 400 && status <= 599) {
    return status;
  }

  return HttpStatus.INTERNAL_SERVER_ERROR;
}

function normalizeHttpBody(
  body: unknown,
  status: number,
  exceptionName?: string,
): Record<string, unknown> {
  if (body && typeof body === "object" && !Array.isArray(body)) {
    const record = body as Record<string, unknown>;
    return {
      ...record,
      statusCode:
        typeof record.statusCode === "number" ? record.statusCode : status,
    };
  }

  return {
    message: typeof body === "string" ? body : defaultMessage(status),
    error: normalizeExceptionName(exceptionName),
    statusCode: status,
  };
}

function defaultMessage(status: number): string {
  return status === HttpStatus.INTERNAL_SERVER_ERROR
    ? "Internal Server Error"
    : "Erro na requisição";
}

function normalizeExceptionName(exceptionName?: string): string {
  return exceptionName?.replace(/Exception$/, "") || "HttpException";
}
