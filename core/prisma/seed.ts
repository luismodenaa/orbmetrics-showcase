import "dotenv/config";
import { PrismaClient, SystemRole } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import * as bcrypt from "bcryptjs";
import { SYNC_QUEUES } from "../src/sync/sync-queue-names";
import { SCHEDULER_DEFINITIONS } from "../src/sync/scheduler-definitions";

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
const prisma = new PrismaClient({ adapter });

async function main() {
  const adminEmail = process.env.ADMIN_SEED_EMAIL?.trim();
  const passwordInput = process.env.ADMIN_SEED_PASSWORD;
  if (!adminEmail || !passwordInput) {
    throw new Error("Defina ADMIN_SEED_EMAIL e ADMIN_SEED_PASSWORD para criar uma conta local.");
  }

  const password = await bcrypt.hash(
    passwordInput,
    12,
  );

  await prisma.user.upsert({
    where: { normalizedEmail: "luisgabriel.modena123@gmail.com" },
    update: {
      email: adminEmail,
      normalizedEmail: "luisgabriel.modena123@gmail.com",
      role: SystemRole.ADMIN,
    },
    create: {
      name: "Luis Modena",
      email: adminEmail,
      normalizedEmail: "luisgabriel.modena123@gmail.com",
      password,
      timezone: "America/Sao_Paulo",
      role: SystemRole.ADMIN,
    },
  });

  console.log("Seed concluído — admins criados.");

  const queueDefaults = [
    { queueName: SYNC_QUEUES.SCHEDULER, concurrency: 1, intervalValue: null as number | null, intervalUnit: null as string | null },
    { queueName: SYNC_QUEUES.WEBHOOK_INGEST, concurrency: 10, intervalValue: null as number | null, intervalUnit: null as string | null },
    { queueName: SYNC_QUEUES.WEBHOOK_MERCADO_LIVRE_INGEST, concurrency: 1, intervalValue: null as number | null, intervalUnit: null as string | null },
    { queueName: SYNC_QUEUES.WEBHOOK_SHOPEE_INGEST, concurrency: 1, intervalValue: null as number | null, intervalUnit: null as string | null },
    { queueName: SYNC_QUEUES.WEBHOOK_PROMOTIONS_INGEST, concurrency: 1, intervalValue: null as number | null, intervalUnit: null as string | null },
    { queueName: SYNC_QUEUES.ORDERS_RECENT_RECONCILE, concurrency: 3, intervalValue: null as number | null, intervalUnit: null as string | null },
    { queueName: SYNC_QUEUES.ORDERS_AUDIT_RECONCILE, concurrency: 2, intervalValue: null as number | null, intervalUnit: null as string | null },
    { queueName: SYNC_QUEUES.ITEMS_RECONCILE, concurrency: 3, intervalValue: null as number | null, intervalUnit: null as string | null },
    { queueName: SYNC_QUEUES.VISITS_RECONCILE, concurrency: 1, intervalValue: null as number | null, intervalUnit: null as string | null },
    { queueName: SYNC_QUEUES.ITEM_VISITS_REFRESH, concurrency: 1, intervalValue: null as number | null, intervalUnit: null as string | null },
    { queueName: SYNC_QUEUES.PROMOTIONS_RECONCILE, concurrency: 2, intervalValue: null as number | null, intervalUnit: null as string | null },
    { queueName: SYNC_QUEUES.PROMOTION_MUTATIONS, concurrency: 1, intervalValue: null as number | null, intervalUnit: null as string | null },
    { queueName: SYNC_QUEUES.ONBOARDING_CORE, concurrency: 1, intervalValue: null as number | null, intervalUnit: null as string | null },
    { queueName: SYNC_QUEUES.ONBOARDING_HISTORY_ADS, concurrency: 1, intervalValue: null as number | null, intervalUnit: null as string | null },
    { queueName: SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS, concurrency: 1, intervalValue: null as number | null, intervalUnit: null as string | null },
    { queueName: SYNC_QUEUES.ADS_RECONCILE, concurrency: 1, intervalValue: null as number | null, intervalUnit: null as string | null },
    { queueName: SYNC_QUEUES.ADS_AUDIT, concurrency: 1, intervalValue: null as number | null, intervalUnit: null as string | null },
    { queueName: SYNC_QUEUES.ADS_LIVE_COST_REFRESH, concurrency: 1, intervalValue: null as number | null, intervalUnit: null as string | null },
    { queueName: SYNC_QUEUES.SALES_DIGEST, concurrency: 4, intervalValue: null as number | null, intervalUnit: null as string | null },
    { queueName: SYNC_QUEUES.ADMIN_BROADCAST, concurrency: 5, intervalValue: null as number | null, intervalUnit: null as string | null },
    { queueName: SYNC_QUEUES.WEB_PUSH_DISPATCH, concurrency: 5, intervalValue: null as number | null, intervalUnit: null as string | null },
  ];

  for (const q of queueDefaults) {
    await prisma.queueConfig.upsert({
      where: { queueName: q.queueName },
      create: q,
      update: {},
    });
  }
  console.log("QueueConfig defaults upserted");

  for (const scheduler of SCHEDULER_DEFINITIONS) {
    await prisma.schedulerConfig.upsert({
      where: { schedulerName: scheduler.name },
      create: {
        schedulerName: scheduler.name,
        patterns: scheduler.defaultPatterns,
      },
      update: {},
    });
  }
  console.log("SchedulerConfig defaults upserted");
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
