import { Injectable, Logger, NestMiddleware } from "@nestjs/common";
import type { NextFunction, Request, Response } from "express";
import { randomUUID } from "node:crypto";
import {
  CacheService,
  NotificationService,
  RequestQueryContext,
  RequestQueryMonitorService,
} from "@orbmetrics/core";

const QUERY_THRESHOLD = 15;
const ALERT_DEDUPE_TTL_SECONDS = 30 * 60;

@Injectable()
export class QueryThresholdAlertMiddleware implements NestMiddleware {
  private readonly logger = new Logger(QueryThresholdAlertMiddleware.name);

  constructor(
    private readonly requestQueryMonitor: RequestQueryMonitorService,
    private readonly cacheService: CacheService,
    private readonly notificationService: NotificationService,
  ) {}

  use(req: Request, res: Response, next: NextFunction): void {
    const context: RequestQueryContext = {
      requestId: randomUUID(),
      method: req.method,
      path: this.normalizePath(req),
      startedAt: Date.now(),
      queryCount: 0,
    };

    this.requestQueryMonitor.run(context, () => {
      res.once("finish", () => {
        void this.handleFinishedRequest(context, req, res);
      });
      next();
    });
  }

  private async handleFinishedRequest(
    context: RequestQueryContext,
    req: Request,
    res: Response,
  ): Promise<void> {
    const routePattern = this.resolveRoutePattern(req);
    const statusCode = res.statusCode;
    const durationMs = Date.now() - context.startedAt;

    if (context.queryCount <= QUERY_THRESHOLD) {
      return;
    }

    this.logger.warn(
      `[query-threshold] ${context.method} ${routePattern} status=${statusCode} queries=${context.queryCount} durationMs=${durationMs}`,
    );

    const dedupeKey = [
      "api-query-threshold",
      context.method,
      routePattern,
      statusCode,
      QUERY_THRESHOLD,
    ].join(":");

    try {
      const shouldAlert = await this.cacheService.setIfAbsentRaw(
        dedupeKey,
        context.requestId,
        ALERT_DEDUPE_TTL_SECONDS,
      );

      if (!shouldAlert) {
        return;
      }

      await this.notificationService.sendDiscordAlert({
        channel: "critical",
        level: "critical",
        title: "Endpoint acima do threshold de queries",
        description:
          `${context.method} ${routePattern} executou ${context.queryCount} queries ` +
          `e ultrapassou o limite de ${QUERY_THRESHOLD}.`,
        fields: [
          { name: "method", value: context.method, inline: true },
          { name: "route", value: routePattern, inline: true },
          { name: "statusCode", value: String(statusCode), inline: true },
          { name: "queries", value: String(context.queryCount), inline: true },
          { name: "durationMs", value: String(durationMs), inline: true },
          { name: "requestId", value: context.requestId, inline: false },
          { name: "path", value: context.path, inline: false },
        ],
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `[query-threshold] falha ao processar alerta para ${context.method} ${routePattern}: ${message}`,
      );
    }
  }

  private resolveRoutePattern(req: Request): string {
    const routePath =
      typeof req.route?.path === "string"
        ? req.route.path
        : this.normalizePath(req);

    const baseUrl = req.baseUrl?.trim() ?? "";
    const combined = `${baseUrl}${routePath}`.trim();
    return combined.length > 0 ? combined : "/";
  }

  private normalizePath(req: Request): string {
    const originalUrl = req.originalUrl?.split("?")[0]?.trim();
    if (originalUrl && originalUrl.length > 0) {
      return originalUrl;
    }
    const path = req.path?.trim();
    return path && path.length > 0 ? path : "/";
  }
}
