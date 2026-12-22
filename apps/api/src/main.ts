import "./instrument";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { ValidationPipe } from "@nestjs/common";
import helmet from "helmet";
import { AppModule } from "./app.module";
import {
  assertAuditIntegrityConfiguration,
  StructuredLoggerService,
} from "@orbmetrics/core";
import * as Sentry from "@sentry/nestjs";
import { CorsOriginDeniedError } from "./common/cors-origin-denied.error";

async function bootstrap() {
  if (!process.env.JWT_SECRET) {
    console.error("[API] ERRO CRÍTICO: JWT_SECRET não definido. Encerrando.");
    process.exit(1);
  }
  if (
    process.env.NODE_ENV === "production" &&
    (!process.env.AUTH_CHALLENGE_HMAC_KEY ||
      Buffer.byteLength(process.env.AUTH_CHALLENGE_HMAC_KEY, "utf8") < 32)
  ) {
    console.error(
      "[API] ERRO CRÍTICO: AUTH_CHALLENGE_HMAC_KEY deve conter pelo menos 32 bytes. Encerrando.",
    );
    process.exit(1);
  }
  if (!process.env.AUTH_CHALLENGE_HMAC_KEY) {
    console.warn(
      "[API] AUTH_CHALLENGE_HMAC_KEY ausente; usando chave efêmera somente neste processo de desenvolvimento.",
    );
  }
  assertAuditIntegrityConfiguration();

  // A Shopee assina o corpo HTTP bruto do Live Push. Não remova rawBody:
  // parsear e serializar o JSON muda os bytes e invalida o HMAC oficial.
  const app = await NestFactory.create(AppModule, {
    rawBody: true,
    bufferLogs: true,
  });
  //const trustedProxies = process.env.TRUSTED_PROXIES
  //  ?.split(",")
  //  .map((value) => value.trim())
  //  .filter(Boolean);
  //if (trustedProxies?.length) {
  //  app.getHttpAdapter().getInstance().set("trust proxy", trustedProxies);
  //}
  const structuredLogger = app.get(StructuredLoggerService);
  app.useLogger(structuredLogger);

  // ── Security headers ────────────────────────────────────────────────────────
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
      crossOriginEmbedderPolicy: false, // API JSON — não serve recursos embeddáveis
    }),
  );

  const allowedOrigins = Array.from(
    new Set(
      [
        "https://orbmetrics.example",
        process.env.FRONTEND_URL,
        ...(process.env.NODE_ENV === "production"
          ? []
          : ["http://localhost:3000"]),
      ]
        .map((value) => value?.trim())
        .filter((value): value is string => Boolean(value)),
    ),
  );

  app.enableCors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }

      structuredLogger.warn(
        { event: "cors_origin_denied", code: "CORS_ORIGIN_DENIED" },
        "CorsPolicy",
      );
      callback(new CorsOriginDeniedError(), false);
    },
    credentials: true,
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true, // rejeita (400) em vez de silenciosamente ignorar props extras
      transform: true,
    }),
  );

  const port = process.env.PORT ?? 3333;
  await app.listen(port);
}

bootstrap().catch(async (err: unknown) => {
  Sentry.captureException(err);
  const isConnRefused =
    err instanceof Error &&
    (err.message.includes('ECONNREFUSED') || (err as NodeJS.ErrnoException).code === 'ECONNREFUSED')

  if (isConnRefused) {
    console.error('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')
    console.error('  [API] Falha ao iniciar — banco de dados inacessível.')
    console.error('  Suba os containers antes de iniciar a aplicação:')
    console.error('    docker compose up -d')
    console.error('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n')
  } else {
    console.error('[API] Falha ao iniciar:', err)
  }

  await Sentry.flush(2_000).catch(() => false)
  process.exit(1)
})
