import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
} from "@nestjs/common";
import { Observable, of } from "rxjs";
import { tap } from "rxjs/operators";
import { CacheService } from "@orbmetrics/core";
import type { Request, Response } from "express";

interface CachedResponse {
  statusCode: number;
  body: unknown;
}

/**
 * Interceptor global de idempotência para requisições POST.
 *
 * Como usar: o cliente envia o header `Idempotency-Key: <uuid>`.
 * Na primeira chamada, a resposta é cacheada no Redis por 24h.
 * Chamadas seguintes com a mesma chave recebem a resposta cacheada
 * sem re-executar a lógica, com o header `X-Idempotent-Replayed: true`.
 *
 * Rotas afetadas: qualquer POST que receba o header.
 * Rotas sem o header não são afetadas.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(private readonly cacheService: CacheService) {}

  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<unknown>> {
    const request = context.switchToHttp().getRequest<Request>();

    if (request.method !== "POST") {
      return next.handle();
    }

    const key = request.headers["idempotency-key"] as string | undefined;

    if (!key) {
      return next.handle();
    }

    // Escopo por usuário — impede que usuário A leia a resposta cacheada do usuário B
    const userId: string = (request.user as { id?: string } | undefined)?.id ?? request.ip ?? "anon";
    const cacheKey = `idempotency:${userId}:${key}`;
    const cached = await this.cacheService.get<CachedResponse>(cacheKey);

    if (cached) {
      const response = context.switchToHttp().getResponse<Response>();
      response.status(cached.statusCode);
      response.setHeader("X-Idempotent-Replayed", "true");
      return of(cached.body);
    }

    return next.handle().pipe(
      tap(async (body) => {
        const response = context.switchToHttp().getResponse<Response>();
        const statusCode = response.statusCode;
        // Só cacheia respostas bem-sucedidas (2xx)
        if (statusCode >= 200 && statusCode < 300) {
          await this.cacheService.set(cacheKey, { statusCode, body }, 86400);
        }
      }),
    );
  }
}
