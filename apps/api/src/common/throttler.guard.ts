import { ExecutionContext, Inject, Injectable, Logger } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";
import {
  InjectThrottlerOptions,
  InjectThrottlerStorage,
  ThrottlerException,
  ThrottlerGuard,
  ThrottlerModuleOptions,
  ThrottlerStorage,
} from "@nestjs/throttler";

// IPs oficiais do Mercado Livre — mesma lista do webhooks.service.ts
const ML_ALLOWED_IPS = new Set([
  "54.88.218.97",
  "18.215.140.160",
  "18.213.114.129",
  "18.206.34.84",
  "35.236.253.169",
  "35.245.91.34",
  "35.245.20.104",
  "35.186.182.146",
]);

@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  private readonly logger = new Logger(AppThrottlerGuard.name);

  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storageService: ThrottlerStorage,
    @Inject(Reflector) reflector: Reflector,
    private readonly jwtService: JwtService,
  ) {
    super(options, storageService, reflector);
  }

  protected async getTracker(req: Record<string, unknown>): Promise<string> {
    // O guard global roda antes do JwtAuthGuard: req.user ainda nao e confiavel.
    // O BFF compartilha IP entre usuarios; use somente o sub de um JWT verificado.
    // Isto escolhe a cota, sem substituir validacao de sessao/roles no auth guard.
    const authorization = (req["headers"] as { authorization?: unknown } | undefined)
      ?.authorization;
    const bearer = typeof authorization === "string"
      ? /^Bearer\s+(\S+)$/i.exec(authorization)
      : null;
    if (bearer) {
      try {
        const payload = await this.jwtService.verifyAsync<Record<string, unknown>>(
          bearer[1],
          {
            algorithms: ["HS256"],
            issuer: "orbmetrics-api",
            audience: ["orbmetrics-web", "orbmetrics-admin"],
          },
        );
        if (
          typeof payload.sub === "string" && payload.sub.length > 0 &&
          ["user_access", "admin_access", "support_access"].includes(
            payload.purpose as string,
          )
        ) {
          return `user:${payload.sub}`;
        }
      } catch {
        // Tokens invalidos/expirados continuam sujeitos ao limite por IP.
      }
    }
    return (req["ip"] as string) || "unknown";
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Record<string, unknown>>();
    const ip = (req["ip"] as string) || "unknown";

    // IPs do ML nunca são bloqueados — passam sem throttle
    if (ML_ALLOWED_IPS.has(ip)) {
      return true;
    }

    try {
      return await super.canActivate(context);
    } catch (err) {
      if (err instanceof ThrottlerException) {
        const url = ((req["url"] as string) ?? "").split("?", 1)[0];
        const method = (req["method"] as string) ?? "";
        this.logger.error(
          `[throttler] Rate limit atingido — ${method} ${url}`,
        );
      }
      throw err;
    }
  }
}
