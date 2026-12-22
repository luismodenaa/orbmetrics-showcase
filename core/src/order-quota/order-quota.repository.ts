import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { billingEntitlementFilters } from "../billing/billing-entitlement-filter";
import { resolveBillingEntitlement } from "../billing/billing-entitlement";
import {
  orderQuotaPeriodBounds,
  orderQuotaPeriodKeyOf,
  type OrderQuotaUsage,
} from "../billing/billing-order-quota";
import { ORDER_CANCELLED_STATUSES } from "../orders/order-status-groups";
import type { IOrderQuotaRepository } from "./interfaces/i-order-quota.repository";
import {
  ORDER_QUOTA_BACKFILL_STATUS,
  type OrderQuotaBackfillRecord,
  type OrderQuotaRecordInput,
} from "./order-quota.types";

const QUOTA_TRANSACTION_OPTIONS = { maxWait: 10_000, timeout: 30_000 } as const;
const CANCELLED_STATUSES: ReadonlyArray<string> = ORDER_CANCELLED_STATUSES;

type Tx = Prisma.TransactionClient;

/** Lock transacional por owner: serializa pedido, ledger, contador, primeira conexão, backfill e recontagem. */
export async function lockOrderQuotaOwner(tx: Tx, ownerId: string): Promise<void> {
  await tx.$queryRaw(
    Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`order-quota:${ownerId}`}, 0))::text AS lock`,
  );
}

async function recountOrderQuotaPeriod(tx: Tx, ownerId: string, periodKey: string): Promise<void> {
  await tx.$executeRaw(Prisma.sql`
    INSERT INTO "OrderQuotaUsage" ("ownerId", "periodKey", "countedOrders", "updatedAt")
    SELECT ${ownerId}, ${periodKey}, COUNT(*)::int, NOW()
    FROM "OrderQuotaEntry" e
    WHERE e."ownerId" = ${ownerId} AND e."periodKey" = ${periodKey} AND e."counted"
    ON CONFLICT ("ownerId", "periodKey") DO UPDATE
      SET "countedOrders" = EXCLUDED."countedOrders", "updatedAt" = NOW()
  `);
}

/** Reconstrói o mês do owner a partir de Order, respeitando a primeira conexão da assinatura, e recalcula o contador. */
async function rebuildOrderQuotaPeriod(tx: Tx, ownerId: string, periodKey: string): Promise<void> {
  const { from, to } = orderQuotaPeriodBounds(periodKey);
  await tx.$executeRaw(Prisma.sql`
    INSERT INTO "OrderQuotaEntry"
      ("marketplaceAccountId", "externalId", "ownerId", "periodKey", "counted", "createdAt", "updatedAt")
    SELECT o."marketplaceAccountId", o."externalId", o."userId", ${periodKey},
           o."status" NOT IN (${Prisma.join(CANCELLED_STATUSES)})
             AND (s."firstMarketplaceConnectedAt" IS NULL OR o."dateCreated" >= s."firstMarketplaceConnectedAt"),
           NOW(), NOW()
    FROM "Order" o
    LEFT JOIN "UserSubscription" s ON s."userId" = o."userId"
    WHERE o."userId" = ${ownerId} AND o."dateCreated" >= ${from} AND o."dateCreated" < ${to}
    ON CONFLICT ("marketplaceAccountId", "externalId") DO UPDATE
      SET "counted" = EXCLUDED."counted", "updatedAt" = NOW()
      WHERE "OrderQuotaEntry"."counted" IS DISTINCT FROM EXCLUDED."counted"
  `);
  await recountOrderQuotaPeriod(tx, ownerId, periodKey);
}

/**
 * Grava a primeira conexão do owner (MIN de MarketplaceAccount.createdAt) dentro da transação que cria a conta ou do
 * preenchimento dos já conectados. Tudo sob o lock do owner, na mesma ordem de lock do upsert de pedido: a data nunca é
 * a do vencedor de uma corrida, e quando ela muda o mês é reconstruído na mesma transação, para ledger e contador
 * nunca divergirem. Só concede a data a quem é Free efetivo agora (mesmo resolvedor da API e do MCP) e é do cadastro
 * elegível; quem já tem a data só pode recuar para um MIN mais antigo, nunca avançar nem renovar. Devolve se gravou.
 */
export async function persistFirstMarketplaceConnection(tx: Tx, userId: string, now: Date = new Date()): Promise<boolean> {
  await lockOrderQuotaOwner(tx, userId);
  const [subscription, configuration] = await Promise.all([
    tx.userSubscription.findUnique({
      where: { userId },
      select: {
        plan: true,
        status: true,
        trialEndsAt: true,
        accessEndsAt: true,
        pricingTermsVersion: true,
        freePlanEligible: true,
        firstMarketplaceConnectedAt: true,
        manualAccess: { select: { plan: true, endsAt: true, revokedAt: true } },
      },
    }),
    tx.billingConfiguration.findUnique({
      where: { id: "orbmetrics" },
      select: { paidModeActivatedAt: true, plansV2ActivatedAt: true },
    }),
  ]);
  if (!subscription) return false;
  if (subscription.firstMarketplaceConnectedAt === null) {
    const freeAvailable = Boolean(configuration?.paidModeActivatedAt && configuration.plansV2ActivatedAt);
    const entitlement = resolveBillingEntitlement(
      subscription,
      configuration?.paidModeActivatedAt ? "PAID" : "BETA",
      now,
      freeAvailable,
    );
    if (subscription.freePlanEligible !== true || entitlement.entitlementSource !== "FREE") return false;
  }
  const changed = await tx.$queryRaw<Array<{ changed: number }>>(Prisma.sql`
    UPDATE "UserSubscription" s
    SET "firstMarketplaceConnectedAt" = m."first"
    FROM (SELECT MIN("createdAt") AS "first" FROM "MarketplaceAccount" WHERE "userId" = ${userId}) m
    WHERE s."userId" = ${userId} AND m."first" IS NOT NULL
      AND (s."firstMarketplaceConnectedAt" IS NULL OR m."first" < s."firstMarketplaceConnectedAt")
    RETURNING 1 AS "changed"
  `);
  if (changed.length === 0) return false;
  await rebuildOrderQuotaPeriod(tx, userId, orderQuotaPeriodKeyOf(now));
  return true;
}

/**
 * Único dono do acesso Prisma ao livro-razão e ao contador da cota mensal de pedidos (fonte operacional, não
 * analytics). Toda escrita de um owner é serializada por um lock transacional por owner: assim o ajuste por delta, a
 * reconstrução do mês e a recontagem nunca perdem atualização, mesmo com webhooks, reconciles e backfill concorrentes.
 */
@Injectable()
export class OrderQuotaRepository implements IOrderQuotaRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Entrada autônoma (transação e lock próprios), para quem só precisa registrar o ledger. */
  async recordOrder(input: OrderQuotaRecordInput): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await this.lockOwner(tx, input.ownerId);
      await this.recordOrderInTransaction(tx, input);
    }, QUOTA_TRANSACTION_OPTIONS);
  }

  /**
   * Registra (ou corrige) o pedido no ledger e ajusta o contador por delta. EXIGE transação aberta com o lock do owner
   * já tomado (`lockOwner`): quem grava o pedido na mesma transação usa isto para que pedido e ledger tenham a mesma
   * ordenação.
   */
  async recordOrderInTransaction(tx: Tx, input: OrderQuotaRecordInput): Promise<void> {
    const periodKey = orderQuotaPeriodKeyOf(input.dateCreated);
    // O histórico anterior à primeira conexão do cadastro Free não consome a cota, em qualquer status. A data é imutável e
    // a leitura acontece sob o lock do owner.
    const subscription = await tx.userSubscription.findUnique({
      where: { userId: input.ownerId },
      select: { firstMarketplaceConnectedAt: true },
    });
    const firstConnectedAt = subscription?.firstMarketplaceConnectedAt ?? null;
    const counted =
      !CANCELLED_STATUSES.includes(input.status) &&
      !(firstConnectedAt && input.dateCreated.getTime() < firstConnectedAt.getTime());
    const where = {
      marketplaceAccountId_externalId: {
        marketplaceAccountId: input.marketplaceAccountId,
        externalId: input.externalId,
      },
    };

    const existing = await tx.orderQuotaEntry.findUnique({ where });
    if (
      existing &&
      existing.ownerId === input.ownerId &&
      existing.periodKey === periodKey &&
      existing.counted === counted
    ) {
      return;
    }
    if (existing) {
      await tx.orderQuotaEntry.update({
        where,
        data: { ownerId: input.ownerId, periodKey, counted },
      });
      if (existing.counted) {
        await this.adjustUsage(tx, existing.ownerId, existing.periodKey, -1);
      }
    } else {
      await tx.orderQuotaEntry.create({
        data: {
          marketplaceAccountId: input.marketplaceAccountId,
          externalId: input.externalId,
          ownerId: input.ownerId,
          periodKey,
          counted,
        },
      });
    }
    if (counted) await this.adjustUsage(tx, input.ownerId, periodKey, 1);
  }

  async findUsage(ownerId: string, periodKey: string): Promise<OrderQuotaUsage> {
    const [usage, backfill] = await Promise.all([
      this.prisma.orderQuotaUsage.findUnique({
        where: { ownerId_periodKey: { ownerId, periodKey } },
        select: { countedOrders: true },
      }),
      this.findCompletedBackfill(periodKey),
    ]);
    return { used: usage ? usage.countedOrders : 0, ready: backfill !== null };
  }

  async findUsageByOwner(ownerIds: string[], periodKey: string): Promise<Map<string, OrderQuotaUsage>> {
    // Leia os contadores depois da confirmação do backfill para não misturar contagem parcial com status pronto.
    const ready = (await this.findCompletedBackfill(periodKey)) !== null;
    const usages = ready
      ? await this.prisma.orderQuotaUsage.findMany({
        where: { ownerId: { in: ownerIds }, periodKey },
        select: { ownerId: true, countedOrders: true },
      })
      : [];
    const counted = new Map(usages.map(({ ownerId, countedOrders }) => [ownerId, countedOrders]));
    return new Map(ownerIds.map((ownerId) => [
      ownerId,
      { used: counted.get(ownerId) ?? 0, ready },
    ]));
  }

  private findCompletedBackfill(periodKey: string) {
    // Uma competência concluída cobre o mês do backfill e os seguintes pela escrita contínua.
    return this.prisma.orderQuotaBackfill.findFirst({
      where: { status: ORDER_QUOTA_BACKFILL_STATUS.COMPLETED, periodKey: { lte: periodKey } },
      select: { periodKey: true },
    });
  }

  findBackfill(periodKey: string): Promise<OrderQuotaBackfillRecord | null> {
    return this.prisma.orderQuotaBackfill.findUnique({
      where: { periodKey },
      select: { periodKey: true, status: true, cursorOwnerId: true, ownersProcessed: true },
    });
  }

  startBackfill(periodKey: string): Promise<OrderQuotaBackfillRecord> {
    return this.prisma.orderQuotaBackfill.upsert({
      where: { periodKey },
      create: { periodKey, status: ORDER_QUOTA_BACKFILL_STATUS.RUNNING },
      update: {},
      select: { periodKey: true, status: true, cursorOwnerId: true, ownersProcessed: true },
    });
  }

  async listOwnersAfter(cursorOwnerId: string | null, limit: number): Promise<string[]> {
    const accounts = await this.prisma.marketplaceAccount.findMany({
      where: cursorOwnerId ? { userId: { gt: cursorOwnerId } } : {},
      distinct: ["userId"],
      orderBy: { userId: "asc" },
      take: limit,
      select: { userId: true },
    });
    return accounts.map((account) => account.userId);
  }

  async rebuildOwnerPeriod(ownerId: string, periodKey: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await this.lockOwner(tx, ownerId);
      await rebuildOrderQuotaPeriod(tx, ownerId, periodKey);
    }, QUOTA_TRANSACTION_OPTIONS);
  }

  /**
   * Preenche a primeira conexão dos cadastros Free elegíveis que já tinham conta antes desta regra (lote limitado,
   * retomável). Candidatos: elegíveis sem data e sem pago vigente nem cortesia vigente (mesmos filtros de entitlement
   * da suspensão); a decisão final é do resolvedor, dentro da transação, sob o lock do owner, junto com a
   * reconstrução do mês. Se algo falhar, a data continua nula e o próximo ciclo repete. Antes da ativação do Free
   * ninguém é candidato.
   */
  async backfillFirstConnections(limit: number): Promise<number> {
    const configuration = await this.prisma.billingConfiguration.findUnique({
      where: { id: "orbmetrics" },
      select: { paidModeActivatedAt: true, plansV2ActivatedAt: true },
    });
    if (!configuration?.paidModeActivatedAt || !configuration.plansV2ActivatedAt) return 0;
    const filters = billingEntitlementFilters(new Date());
    const candidates = await this.prisma.userSubscription.findMany({
      where: {
        freePlanEligible: true,
        firstMarketplaceConnectedAt: null,
        user: { marketplaceAccounts: { some: {} } },
        NOT: [filters.paid, filters.manual],
      },
      orderBy: { userId: "asc" },
      take: limit,
      select: { userId: true },
    });
    for (const { userId } of candidates) {
      await this.prisma.$transaction(async (tx) => {
        await persistFirstMarketplaceConnection(tx, userId);
      }, QUOTA_TRANSACTION_OPTIONS);
    }
    return candidates.length;
  }

  async advanceBackfill(periodKey: string, cursorOwnerId: string, owners: number): Promise<void> {
    await this.prisma.orderQuotaBackfill.update({
      where: { periodKey },
      data: { cursorOwnerId, ownersProcessed: { increment: owners } },
    });
  }

  async completeBackfill(periodKey: string, owners: number): Promise<void> {
    await this.prisma.orderQuotaBackfill.update({
      where: { periodKey },
      data: {
        status: ORDER_QUOTA_BACKFILL_STATUS.COMPLETED,
        completedAt: new Date(),
        ownersProcessed: { increment: owners },
      },
    });
  }

  async findDriftedOwners(periodKey: string, limit: number): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<Array<{ ownerId: string }>>(Prisma.sql`
      SELECT u."ownerId"
      FROM "OrderQuotaUsage" u
      WHERE u."periodKey" = ${periodKey}
        AND u."countedOrders" <> (
          SELECT COUNT(*)::int FROM "OrderQuotaEntry" e
          WHERE e."ownerId" = u."ownerId" AND e."periodKey" = u."periodKey" AND e."counted"
        )
      LIMIT ${limit}
    `);
    return rows.map((row) => row.ownerId);
  }

  async recountOwnerPeriod(ownerId: string, periodKey: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await this.lockOwner(tx, ownerId);
      await recountOrderQuotaPeriod(tx, ownerId, periodKey);
    }, QUOTA_TRANSACTION_OPTIONS);
  }

  /** Lock transacional por owner: serializa pedido, ledger, contador, backfill e recontagem do mesmo owner. */
  lockOwner(tx: Tx, ownerId: string): Promise<void> {
    return lockOrderQuotaOwner(tx, ownerId);
  }

  /** Delta atômico, nunca negativo. Chamado sempre sob o lock do owner. */
  private async adjustUsage(tx: Tx, ownerId: string, periodKey: string, delta: 1 | -1): Promise<void> {
    await tx.$executeRaw(Prisma.sql`
      INSERT INTO "OrderQuotaUsage" ("ownerId", "periodKey", "countedOrders", "updatedAt")
      VALUES (${ownerId}, ${periodKey}, ${Math.max(delta, 0)}, NOW())
      ON CONFLICT ("ownerId", "periodKey") DO UPDATE
        SET "countedOrders" = GREATEST("OrderQuotaUsage"."countedOrders" + ${delta}, 0), "updatedAt" = NOW()
    `);
  }

}
