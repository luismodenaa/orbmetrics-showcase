import "reflect-metadata";
import "./instrument";
import {
  assertAuditIntegrityConfiguration,
  StructuredLoggerService,
} from "@orbmetrics/core";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import * as Sentry from "@sentry/nestjs";

async function bootstrap() {
  assertAuditIntegrityConfiguration();
  const app = await NestFactory.createApplicationContext(AppModule, {
    bufferLogs: true,
  });
  app.useLogger(app.get(StructuredLoggerService));
  app.enableShutdownHooks();
  console.log("OrbMetrics Workers running — listening to BullMQ queues");
}

bootstrap().catch(async (err: unknown) => {
  Sentry.captureException(err);
  const isConnRefused =
    err instanceof Error &&
    (err.message.includes('ECONNREFUSED') || (err as NodeJS.ErrnoException).code === 'ECONNREFUSED')

  if (isConnRefused) {
    console.error('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')
    console.error('  [Workers] Falha ao iniciar — banco de dados inacessível.')
    console.error('  Suba os containers antes de iniciar a aplicação:')
    console.error('    docker compose up -d')
    console.error('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n')
  } else {
    console.error('[Workers] Falha ao iniciar:', err)
  }

  await Sentry.flush(2_000).catch(() => false)
  process.exit(1)
})
