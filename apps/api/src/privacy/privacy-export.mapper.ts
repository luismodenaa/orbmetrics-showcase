import type { PrivacyRequestCompletion } from "@orbmetrics/core";
import type { PrivacyRepository } from "./privacy.repository";

type PortableDataBundle = NonNullable<
  Awaited<ReturnType<PrivacyRepository["getPortableData"]>>
>;

type JsonObject = Record<string, unknown>;

export const PRIVACY_EXPORT_SCHEMA_VERSION =
  "orbmetrics-privacy-export-v1" as const;

export type PrivacyExportSchemaVersion = typeof PRIVACY_EXPORT_SCHEMA_VERSION;

export interface PrivacyExportFile {
  path: string;
  description: string;
  payload: unknown;
  recordCount?: number;
}

export interface BuildPrivacyExportInput {
  data: PortableDataBundle;
  generatedAt: string;
  privacyRequest: PrivacyRequestCompletion;
}

export interface PrivacyExportBundle {
  manifest: JsonObject;
  files: PrivacyExportFile[];
}

export function buildPrivacyExportBundle(
  input: BuildPrivacyExportInput,
): PrivacyExportBundle {
  const { data, generatedAt, privacyRequest } = input;
  const refs = buildExportRefs(data);

  const files: PrivacyExportFile[] = [
    file(
      "privacy/privacy-request.json",
      "Recibo e datas da solicitação LGPD de exportação.",
      privacyRequest,
    ),
    file("account/profile.json", "Dados básicos da conta.", {
      name: data.user.name,
      email: data.user.email,
      timezone: data.user.timezone,
      accountType: data.user.role,
      emailVerification: {
        verifiedAt: toIso(data.user.emailVerifiedAt),
        pendingEmail: data.user.pendingEmail,
      },
      createdAt: toIso(data.user.createdAt),
      updatedAt: toIso(data.user.updatedAt),
    }),
    file(
      "account/security.json",
      "Eventos e sinais de segurança sem hashes, IPs brutos ou segredos.",
      {
        trustedDevices: data.security.trustedDevices.map((device) =>
          clean({
            firstSeenAt: toIso(device.firstSeenAt),
            lastSeenAt: toIso(device.lastSeenAt),
            trustedAt: toIso(device.trustedAt),
            expiresAt: toIso(device.expiresAt),
            revokedAt: toIso(device.revokedAt),
            approximateLastLocation: clean({
              country: device.lastCountry,
              region: device.lastRegion,
              city: device.lastCity,
            }),
            createdAt: toIso(device.createdAt),
            updatedAt: toIso(device.updatedAt),
          }),
        ),
        authenticationChallenges: data.security.authChallenges.map((challenge) =>
          clean({
            type: toPublicAuthChallengeType(challenge.type),
            targetEmail: challenge.targetEmail,
            attempts: challenge.attempts,
            maxAttempts: challenge.maxAttempts,
            expiresAt: toIso(challenge.expiresAt),
            usedAt: toIso(challenge.usedAt),
            createdAt: toIso(challenge.createdAt),
            updatedAt: toIso(challenge.updatedAt),
          }),
        ),
        accessMethods: data.security.authIdentities.map((identity) => ({
          provider: identity.provider.toLowerCase(),
          providerSubject: identity.providerSubject,
          providerEmail: identity.providerEmail,
          emailVerifiedAt: toIso(identity.emailVerifiedAt),
          privateRelayEmail: identity.isPrivateEmail,
          lastUsedAt: toIso(identity.lastUsedAt),
          createdAt: toIso(identity.createdAt),
          updatedAt: toIso(identity.updatedAt),
        })),
        sessions: data.security.authSessions.map((session) => ({
          persistent: session.rememberMe,
          idleExpiresAt: toIso(session.idleExpiresAt),
          absoluteExpiresAt: toIso(session.absoluteExpiresAt),
          lastSeenAt: toIso(session.lastSeenAt),
          revokedAt: toIso(session.revokedAt),
          createdAt: toIso(session.createdAt),
          updatedAt: toIso(session.updatedAt),
        })),
      },
      data.security.trustedDevices.length +
        data.security.authChallenges.length +
        data.security.authIdentities.length +
        data.security.authSessions.length,
    ),
    file(
      "account/notifications.json",
      "Notificações exibidas para a conta, sem metadados internos.",
      data.notifications.map((notification) => ({
        type: notification.type,
        title: notification.title,
        body: notification.body,
        read: notification.read,
        createdAt: toIso(notification.createdAt),
      })),
      data.notifications.length,
    ),
    file(
      "account/waitlist-entry.json",
      "Registro de lista de espera associado ao e-mail da conta, quando existir.",
      data.waitlistEntry
        ? {
            email: data.waitlistEntry.email,
            registeredAt: toIso(data.waitlistEntry.createdAt),
          }
        : null,
    ),
    file(
      "privacy/cookie-consent.json",
      "Preferências e histórico de consentimento de cookies sem identificadores técnicos brutos.",
      {
        currentPreferences: data.privacy.cookieConsentPreferences.map((preference) =>
          clean({
            categories: {
              necessary: preference.necessary,
              analytics: preference.analytics,
              marketing: preference.marketing,
              preferences: preference.preferences,
            },
            policyVersion: preference.policyVersion,
            bannerVersion: preference.bannerVersion,
            lastAction: preference.lastAction,
            expiresAt: toIso(preference.expiresAt),
            createdAt: toIso(preference.createdAt),
            updatedAt: toIso(preference.updatedAt),
          }),
        ),
        events: data.privacy.cookieConsentEvents.map((event) =>
          clean({
            action: event.action,
            categories: {
              necessary: event.necessary,
              analytics: event.analytics,
              marketing: event.marketing,
              preferences: event.preferences,
            },
            policyVersion: event.policyVersion,
            bannerVersion: event.bannerVersion,
            pagePath: event.pagePath,
            recordedAt: toIso(event.createdAt),
            retentionUntil: toIso(event.retentionUntil),
          }),
        ),
      },
      data.privacy.cookieConsentPreferences.length +
        data.privacy.cookieConsentEvents.length,
    ),
    file(
      "account/team.json",
      "Vínculos, papéis e convites de equipe em formato público.",
      toPublicTeam(data),
      (data.team.memberOf ? 1 : 0) +
        data.team.ownedRoles.length +
        data.team.ownedInvites.length,
    ),
    file(
      "marketplace/accounts.json",
      "Contas de marketplace conectadas.",
      data.marketplaces.accounts.map((account) => toPublicMarketplaceAccount(account, refs)),
      data.marketplaces.accounts.length,
    ),
    file(
      "marketplace/tax-history.json",
      "Histórico de configuração tributária por conta de marketplace.",
      data.marketplaces.taxHistory.map((entry) =>
        clean({
          marketplaceAccountRef: accountRef(refs, entry.marketplaceAccountId),
          taxConfiguration: toPublicTaxConfiguration(entry),
          effectiveFrom: toIso(entry.effectiveFrom),
          recordedAt: toIso(entry.createdAt),
        }),
      ),
      data.marketplaces.taxHistory.length,
    ),
    file(
      "marketplace/synchronization.json",
      "Estado público de sincronização das contas conectadas.",
      data.marketplaces.onboardingStates.map((state) =>
        clean({
          marketplaceAccountRef: accountRef(refs, state.marketplaceAccountId),
          marketplace: state.marketplace,
          status: state.status,
          stage: state.currentPhase,
          snapshotsCompleted: state.snapshotsCompleted,
          lastIssue: state.lastErrorPhase
            ? { stage: state.lastErrorPhase, present: true }
            : null,
          startedAt: toIso(state.startedAt),
          lastCheckpointAt: toIso(state.lastCheckpointAt),
          completedAt: toIso(state.completedAt),
          createdAt: toIso(state.createdAt),
          updatedAt: toIso(state.updatedAt),
        }),
      ),
      data.marketplaces.onboardingStates.length,
    ),
    file(
      "catalog/items.json",
      "Catálogo de itens sincronizados, sem IDs internos.",
      data.catalog.items.map((item) => toPublicItem(item, refs)),
      data.catalog.items.length,
    ),
    file(
      "orders/orders.json",
      "Pedidos transacionais exportáveis, sem IDs internos do OrbMetrics.",
      data.orders.map((order) => toPublicOrder(order, refs)),
      data.orders.length,
    ),
    file(
      "promotions/promotions.json",
      "Promoções e itens associados em formato público.",
      data.promotions.map((promotion) => toPublicPromotion(promotion, refs)),
      data.promotions.length,
    ),
    file(
      "financial/categories.json",
      "Categorias financeiras.",
      data.financial.categories.map((category) =>
        clean({
          categoryRef: categoryRef(refs, category.id),
          name: category.name,
          type: category.type,
          dreGroup: category.dreGroup,
          systemCategory: category.isSystem,
          active: category.active,
          sortOrder: category.sortOrder,
          createdAt: toIso(category.createdAt),
          updatedAt: toIso(category.updatedAt),
        }),
      ),
      data.financial.categories.length,
    ),
    file(
      "financial/entries.json",
      "Lançamentos financeiros.",
      data.financial.entries.map((entry) => toPublicFinancialEntry(entry, refs)),
      data.financial.entries.length,
    ),
    file(
      "financial/recurrences.json",
      "Recorrências financeiras.",
      data.financial.recurrences.map((recurrence) =>
        toPublicFinancialRecurrence(recurrence, refs),
      ),
      data.financial.recurrences.length,
    ),
    file(
      "financial/statement-snapshots.json",
      "Snapshots mensais do demonstrativo financeiro, sem JSON interno bruto.",
      data.financial.statementSnapshots.map((snapshot) =>
        toPublicFinancialStatement(snapshot, refs),
      ),
      data.financial.statementSnapshots.length,
    ),
    file(
      "analytics/revenue-daily.json",
      "Snapshots diários de receita.",
      data.analytics.dailyRevenueSnapshots.map((snapshot) =>
        toPublicRevenueSnapshot(snapshot, "day", refs),
      ),
      data.analytics.dailyRevenueSnapshots.length,
    ),
    file(
      "analytics/revenue-weekly.json",
      "Snapshots semanais de receita.",
      data.analytics.weeklyRevenueSnapshots.map((snapshot) =>
        toPublicRevenueSnapshot(snapshot, "week", refs),
      ),
      data.analytics.weeklyRevenueSnapshots.length,
    ),
    file(
      "analytics/revenue-monthly.json",
      "Snapshots mensais de receita.",
      data.analytics.monthlyRevenueSnapshots.map((snapshot) =>
        toPublicRevenueSnapshot(snapshot, "month", refs),
      ),
      data.analytics.monthlyRevenueSnapshots.length,
    ),
    file(
      "analytics/revenue-awards.json",
      "Agregados de premiações por receita.",
      data.analytics.revenueAwardAggregates.map((aggregate) =>
        clean({
          marketplaceAccountRef: accountRef(refs, aggregate.marketplaceAccountId),
          marketplace: aggregate.marketplace,
          lifetimeRevenue: aggregate.lifetimeRevenue,
          currentTier: aggregate.currentTier,
          nextTier: aggregate.nextTier,
          progressRatio: aggregate.progressRatio,
          computedAt: toIso(aggregate.computedAt),
          createdAt: toIso(aggregate.createdAt),
          updatedAt: toIso(aggregate.updatedAt),
        }),
      ),
      data.analytics.revenueAwardAggregates.length,
    ),
    file(
      "analytics/item-performance.json",
      "Snapshots de performance dos itens.",
      data.analytics.itemPerformanceSnapshots.map((snapshot) =>
        clean({
          marketplaceAccountRef: accountRef(refs, snapshot.marketplaceAccountId),
          itemRef: itemRefByMarketplaceId(
            refs,
            snapshot.marketplaceAccountId,
            snapshot.externalId,
          ),
          marketplaceItemId: snapshot.externalId,
          marketplace: snapshot.marketplace,
          date: toIso(snapshot.date),
          metrics: {
            revenue: snapshot.revenue,
            soldQuantity: snapshot.soldQty,
            visits: snapshot.visits,
          },
          updatedAt: toIso(snapshot.updatedAt),
        }),
      ),
      data.analytics.itemPerformanceSnapshots.length,
    ),
    file(
      "analytics/ads-daily.json",
      "Snapshots diários de publicidade.",
      data.analytics.dailyAdSnapshots.map((snapshot) =>
        toPublicAdSnapshot(snapshot, refs),
      ),
      data.analytics.dailyAdSnapshots.length,
    ),
    file(
      "analytics/ads-campaigns-daily.json",
      "Snapshots diários de campanhas de publicidade.",
      data.analytics.dailyAdCampaignSnapshots.map((snapshot) =>
        toPublicAdCampaignSnapshot(snapshot, refs),
      ),
      data.analytics.dailyAdCampaignSnapshots.length,
    ),
    file(
      "analytics/ads-items-daily.json",
      "Snapshots diários de anúncios por item.",
      data.analytics.dailyAdItemSnapshots.map((snapshot) =>
        toPublicAdItemSnapshot(snapshot, refs),
      ),
      data.analytics.dailyAdItemSnapshots.length,
    ),
    file(
      "support/tickets.json",
      "Chamados, mensagens, anexos e histórico de suporte sem IDs internos.",
      data.support.tickets.map((ticket, index) =>
        toPublicSupportTicket(ticket, index),
      ),
      data.support.tickets.length,
    ),
    file(
      "operational/synchronization-summary.json",
      "Resumo operacional sem nomes de filas, jobs, payloads ou erros internos.",
      {
        totalEvents: data.operational.syncEvents.length,
        totalFailures: data.operational.syncFailures.length,
        eventsByStatus: countBy(data.operational.syncEvents, (event) => event.status),
        failuresByStatus: countBy(
          data.operational.syncFailures,
          (failure) => failure.status,
        ),
        retryableFailures: data.operational.syncFailures.filter(
          (failure) => failure.retryable,
        ).length,
        unresolvedFailures: data.operational.syncFailures.filter(
          (failure) => !failure.resolvedAt,
        ).length,
        latestEventAt: latestIso(
          data.operational.syncEvents.map((event) => event.createdAt),
        ),
        latestFailureAt: latestIso(
          data.operational.syncFailures.map((failure) => failure.lastSeenAt),
        ),
      },
    ),
  ];

  const manifest = {
    format: "orbmetrics-privacy-export",
    schemaVersion: PRIVACY_EXPORT_SCHEMA_VERSION,
    generatedAt,
    privacyRequest,
    publicSchema: true,
    notes: [
      "Este arquivo usa um schema público de portabilidade, não o schema interno do banco.",
      "IDs internos, hashes, tokens, chaves de storage, nomes de filas, jobs e payloads técnicos foram omitidos.",
      "Campos terminados em Ref são referências locais deste arquivo ZIP e não identificadores internos do OrbMetrics.",
    ],
    files: [
      {
        path: "manifest.json",
        description: "Índice do arquivo de exportação.",
      },
      ...files.map(({ payload: _payload, ...fileMetadata }) => fileMetadata),
    ],
  };

  return { manifest, files };
}

function file(
  path: string,
  description: string,
  payload: unknown,
  recordCount?: number,
): PrivacyExportFile {
  return {
    path,
    description,
    payload,
    ...(recordCount !== undefined && { recordCount }),
  };
}

function buildExportRefs(data: PortableDataBundle) {
  const marketplaceAccounts = buildRefMap(data.marketplaces.accounts, "marketplace_account");
  const financialCategories = buildRefMap(data.financial.categories, "financial_category");
  const financialRecurrences = buildRefMap(
    data.financial.recurrences,
    "financial_recurrence",
  );
  const catalogItems = buildRefMap(data.catalog.items, "item");
  const itemsByMarketplaceId = new Map<string, string>();

  data.catalog.items.forEach((item) => {
    itemsByMarketplaceId.set(
      `${item.marketplaceAccountId}:${item.externalId}`,
      itemRef(catalogItems, item.id),
    );
  });

  return {
    marketplaceAccounts,
    financialCategories,
    financialRecurrences,
    catalogItems,
    itemsByMarketplaceId,
  };
}

function buildRefMap<T extends { id: string }>(
  rows: T[],
  prefix: string,
): Map<string, string> {
  return new Map(rows.map((row, index) => [row.id, `${prefix}_${index + 1}`]));
}

function accountRef(
  refs: ReturnType<typeof buildExportRefs>,
  id: string | null | undefined,
): string | null {
  return id ? refs.marketplaceAccounts.get(id) ?? null : null;
}

function categoryRef(
  refs: ReturnType<typeof buildExportRefs>,
  id: string | null | undefined,
): string | null {
  return id ? refs.financialCategories.get(id) ?? null : null;
}

function recurrenceRef(
  refs: ReturnType<typeof buildExportRefs>,
  id: string | null | undefined,
): string | null {
  return id ? refs.financialRecurrences.get(id) ?? null : null;
}

function itemRef(refs: Map<string, string>, id: string): string {
  return refs.get(id) ?? "item_unknown";
}

function itemRefByMarketplaceId(
  refs: ReturnType<typeof buildExportRefs>,
  marketplaceAccountId: string,
  marketplaceItemId: string,
): string | null {
  return refs.itemsByMarketplaceId.get(`${marketplaceAccountId}:${marketplaceItemId}`) ?? null;
}

function toPublicMarketplaceAccount(
  account: PortableDataBundle["marketplaces"]["accounts"][number],
  refs: ReturnType<typeof buildExportRefs>,
): JsonObject {
  return clean({
    marketplaceAccountRef: accountRef(refs, account.id),
    marketplace: account.marketplace,
    seller: {
      externalSellerId: account.externalId,
      name: account.sellerName,
    },
    connection: {
      active: account.isActive,
      health: account.tokenStatus,
    },
    synchronization: {
      status: account.syncStatus,
      progressPercent: account.syncProgress,
      lastSyncedAt: toIso(account.lastSyncAt),
    },
    productAds: {
      enabled: account.hasProductAds,
      advertiserExternalId: account.advertiserId,
      siteId: account.advertiserSiteId,
    },
    taxConfiguration: toPublicTaxConfiguration(account),
    sellerReputation: clean({
      level: account.reputationLevelId,
      powerSeller: account.reputationPowerSeller,
      positiveRate: account.reputationPositiveRate,
      negativeRate: account.reputationNegativeRate,
      neutralRate: account.reputationNeutralRate,
      claimsRate: account.reputationClaimsRate,
      delayedRate: account.reputationDelayedRate,
      cancellationsRate: account.reputationCancellationsRate,
      totalSales: account.reputationTotalSales,
      completedSales: account.reputationCompletedSales,
      salesLast60Days: account.reputationSales60d,
      lastSyncedAt: toIso(account.reputationLastSyncedAt),
    }),
    createdAt: toIso(account.createdAt),
    updatedAt: toIso(account.updatedAt),
  });
}

function toPublicTaxConfiguration(value: {
  taxRegime?: unknown;
  taxRatePercent?: unknown;
  taxConfigNotes?: unknown;
  taxIrpjPercent?: unknown;
  taxCsllPercent?: unknown;
  taxPisPercent?: unknown;
  taxCofinsPercent?: unknown;
  taxIcmsPercent?: unknown;
  taxIssPercent?: unknown;
  taxConfiguredAt?: Date | null;
}): JsonObject {
  return clean({
    regime: value.taxRegime,
    effectiveRatePercent: value.taxRatePercent,
    notes: value.taxConfigNotes,
    federalRatesPercent: clean({
      irpj: value.taxIrpjPercent,
      csll: value.taxCsllPercent,
      pis: value.taxPisPercent,
      cofins: value.taxCofinsPercent,
    }),
    stateRatesPercent: clean({
      icms: value.taxIcmsPercent,
    }),
    municipalRatesPercent: clean({
      iss: value.taxIssPercent,
    }),
    configuredAt: toIso(value.taxConfiguredAt),
  });
}

function toPublicTeam(data: PortableDataBundle): JsonObject {
  return {
    memberOf: data.team.memberOf
      ? clean({
          owner: data.team.memberOf.owner,
          roleName: data.team.memberOf.role?.name,
          active: data.team.memberOf.isActive,
          removedAt: toIso(data.team.memberOf.deletedAt),
          joinedAt: toIso(data.team.memberOf.createdAt),
        })
      : null,
    ownedRoles: data.team.ownedRoles.map((role) =>
      clean({
        name: role.name,
        createdAt: toIso(role.createdAt),
        updatedAt: toIso(role.updatedAt),
        members: role.members.map((member) =>
          clean({
            user: member.user,
            active: member.isActive,
            removedAt: toIso(member.deletedAt),
            joinedAt: toIso(member.createdAt),
          }),
        ),
      }),
    ),
    ownedInvites: data.team.ownedInvites.map((invite) => ({
      email: invite.email,
      expiresAt: toIso(invite.expiresAt),
      invitedAt: toIso(invite.createdAt),
    })),
  };
}

function toPublicItem(
  item: PortableDataBundle["catalog"]["items"][number],
  refs: ReturnType<typeof buildExportRefs>,
): JsonObject {
  return clean({
    itemRef: itemRef(refs.catalogItems, item.id),
    marketplaceAccountRef: accountRef(refs, item.marketplaceAccountId),
    marketplaceItemId: item.externalId,
    marketplace: item.marketplace,
    title: item.title,
    price: item.price,
    currency: item.currencyId,
    status: item.status,
    thumbnailUrl: item.thumbnail,
    marketplaceCategoryId: item.categoryId,
    marketplaceUrl: item.permalink,
    inventory: {
      availableQuantity: item.availableQty,
      soldQuantity: item.soldQty,
    },
    metrics: {
      visits: item.visits,
      healthScore: item.healthScore,
    },
    sellerSku: item.sku,
    configuredCost: item.cost,
    variations: item.variations.map((variation) => ({
      marketplaceVariationId: variation.externalVariationId,
      sellerSku: variation.sku,
      configuredCost: variation.cost,
      price: variation.price,
      attributes: variation.attributeCombinations,
    })),
    syncedAt: toIso(item.syncedAt),
  });
}

function toPublicOrder(
  order: PortableDataBundle["orders"][number],
  refs: ReturnType<typeof buildExportRefs>,
): JsonObject {
  return clean({
    marketplaceOrderId: order.externalId,
    marketplaceAccountRef: accountRef(refs, order.marketplaceAccountId),
    marketplace: order.marketplace,
    status: order.status,
    amounts: {
      total: order.totalAmount,
      taxes: order.taxesAmount,
      shippingCost: order.shippingCost,
      currency: order.currencyId,
    },
    shipping: clean({
      marketplaceShippingId: order.shippingId,
    }),
    items: toPublicOrderItems(order.orderItems),
    createdAt: toIso(order.dateCreated),
    closedAt: toIso(order.dateClosed),
    lastUpdatedAt: toIso(order.dateLastUpdated),
    syncedAt: toIso(order.syncedAt),
  });
}

function toPublicOrderItems(value: unknown): JsonObject[] {
  if (!Array.isArray(value)) return [];

  return value
    .map((item) => {
      const record = asRecord(item);
      if (!record) return null;

      return clean({
        marketplaceItemId: stringValue(
          record.itemId ?? record.item_id ?? record.id,
        ),
        title: stringValue(record.title),
        quantity: numberValue(record.quantity),
        unitPrice: numberValue(record.unitPrice ?? record.unit_price),
        saleFee: numberValue(record.saleFee ?? record.sale_fee),
        discountAmount: numberValue(
          record.discountAmount ?? record.discount_amount,
        ),
        sellerSku: stringValue(record.sku ?? record.sellerSku),
        variationId: stringValue(record.variationId ?? record.variation_id),
      });
    })
    .filter((item): item is JsonObject => Boolean(item && Object.keys(item).length));
}

function toPublicPromotion(
  promotion: PortableDataBundle["promotions"][number],
  refs: ReturnType<typeof buildExportRefs>,
): JsonObject {
  return clean({
    marketplacePromotionId: promotion.mlId,
    marketplaceAccountRef: accountRef(refs, promotion.marketplaceAccountId),
    marketplace: promotion.marketplace,
    type: promotion.type,
    status: promotion.status,
    name: promotion.name,
    dates: clean({
      startsAt: toIso(promotion.startDate),
      finishesAt: toIso(promotion.finishDate),
      deadlineAt: toIso(promotion.deadlineDate),
    }),
    benefit: clean({
      type: promotion.benefitType,
      marketplacePercent: promotion.benefitMeliPercent,
      sellerPercent: promotion.benefitSellerPercent,
      subtype: promotion.subType,
    }),
    items: promotion.items.map((item) =>
      clean({
        marketplaceItemId: item.mlItemId,
        offerId: item.offerId,
        status: item.status,
        pricing: {
          originalPrice: item.originalPrice,
          dealPrice: item.dealPrice,
          discountPercent: item.discountPercent,
          fixedPercentage: item.fixedPercentage,
          fixedAmount: item.fixedAmount,
          minDiscountedPrice: item.minDiscountedPrice,
          maxDiscountedPrice: item.maxDiscountedPrice,
          suggestedPrice: item.suggestedPrice,
          topDealPrice: item.topDealPrice,
        },
        stock: clean({
          min: item.stockMin,
          max: item.stockMax,
          remaining: item.remainingStock,
        }),
        syncedAt: toIso(item.syncedAt),
        updatedAt: toIso(item.updatedAt),
      }),
    ),
    syncedAt: toIso(promotion.syncedAt),
    createdAt: toIso(promotion.createdAt),
    updatedAt: toIso(promotion.updatedAt),
  });
}

function toPublicFinancialEntry(
  entry: PortableDataBundle["financial"]["entries"][number],
  refs: ReturnType<typeof buildExportRefs>,
): JsonObject {
  return clean({
    marketplaceAccountRef: accountRef(refs, entry.marketplaceAccountId),
    categoryRef: categoryRef(refs, entry.categoryId),
    recurrenceRef: recurrenceRef(refs, entry.recurrenceId),
    type: entry.type,
    origin: entry.origin,
    status: entry.status,
    dates: clean({
      competenceDate: toIso(entry.competenceDate),
      cashDate: toIso(entry.cashDate),
      dueDate: toIso(entry.dueDate),
    }),
    amount: entry.amount,
    description: entry.description,
    notes: entry.notes,
    createdAt: toIso(entry.createdAt),
    updatedAt: toIso(entry.updatedAt),
  });
}

function toPublicFinancialRecurrence(
  recurrence: PortableDataBundle["financial"]["recurrences"][number],
  refs: ReturnType<typeof buildExportRefs>,
): JsonObject {
  return clean({
    marketplaceAccountRef: accountRef(refs, recurrence.marketplaceAccountId),
    categoryRef: categoryRef(refs, recurrence.categoryId),
    recurrenceRef: recurrenceRef(refs, recurrence.id),
    type: recurrence.type,
    amount: recurrence.amount,
    description: recurrence.description,
    frequency: recurrence.frequency,
    dayOfMonth: recurrence.dayOfMonth,
    active: recurrence.active,
    startDate: toIso(recurrence.startDate),
    endDate: toIso(recurrence.endDate),
    nextRunAt: toIso(recurrence.nextRunAt),
    createdAt: toIso(recurrence.createdAt),
    updatedAt: toIso(recurrence.updatedAt),
  });
}

function toPublicFinancialStatement(
  snapshot: PortableDataBundle["financial"]["statementSnapshots"][number],
  refs: ReturnType<typeof buildExportRefs>,
): JsonObject {
  return clean({
    marketplaceAccountRef: accountRef(refs, snapshot.marketplaceAccountId),
    period: {
      granularity: snapshot.granularity,
      start: toIso(snapshot.periodStart),
      end: toIso(snapshot.periodEnd),
      month: toIso(snapshot.monthKey),
      status: snapshot.status,
    },
    totals: {
      grossRevenue: snapshot.grossRevenue,
      salesDeductions: snapshot.salesDeductions,
      netRevenue: snapshot.netRevenue,
      marketplaceFees: snapshot.marketplaceFees,
      shippingCosts: snapshot.shippingCosts,
      adsSpend: snapshot.adsSpend,
      cogs: snapshot.cogs,
      taxes: snapshot.taxes,
      grossProfit: snapshot.grossProfit,
      operationalExpenses: snapshot.operationalExpenses,
      financialExpenses: snapshot.financialExpenses,
      otherIncome: snapshot.otherIncome,
      otherExpenses: snapshot.otherExpenses,
      manualIncome: snapshot.manualIncome,
      manualExpenses: snapshot.manualExpenses,
      importedAdjustments: snapshot.importedAdjustments,
      netProfit: snapshot.netProfit,
      contributionMarginPercent: snapshot.contributionMarginPercent,
      netMarginPercent: snapshot.netMarginPercent,
    },
    computedAt: toIso(snapshot.computedAt),
    createdAt: toIso(snapshot.createdAt),
    updatedAt: toIso(snapshot.updatedAt),
  });
}

function toPublicRevenueSnapshot(
  snapshot:
    | PortableDataBundle["analytics"]["dailyRevenueSnapshots"][number]
    | PortableDataBundle["analytics"]["weeklyRevenueSnapshots"][number]
    | PortableDataBundle["analytics"]["monthlyRevenueSnapshots"][number],
  granularity: "day" | "week" | "month",
  refs: ReturnType<typeof buildExportRefs>,
): JsonObject {
  const periodStart =
    "date" in snapshot
      ? snapshot.date
      : "weekStart" in snapshot
        ? snapshot.weekStart
        : snapshot.monthStart;

  return clean({
    marketplaceAccountRef: accountRef(refs, snapshot.marketplaceAccountId),
    marketplace: snapshot.marketplace,
    period: {
      granularity,
      start: toIso(periodStart),
    },
    metrics: clean({
      revenue: snapshot.revenue,
      orders: snapshot.orders,
      totalUnits: snapshot.totalUnits,
      averageTicket: snapshot.avgTicket,
      cancelledOrders: snapshot.cancelledOrders,
      visits: snapshot.visits,
      adSpend: "adSpend" in snapshot ? snapshot.adSpend : undefined,
      grossProfit: "grossProfit" in snapshot ? snapshot.grossProfit : undefined,
      profitMargin: "profitMargin" in snapshot ? snapshot.profitMargin : undefined,
    }),
    updatedAt: toIso(snapshot.updatedAt),
  });
}

function toPublicAdSnapshot(
  snapshot: PortableDataBundle["analytics"]["dailyAdSnapshots"][number],
  refs: ReturnType<typeof buildExportRefs>,
): JsonObject {
  return clean({
    marketplaceAccountRef: accountRef(refs, snapshot.marketplaceAccountId),
    marketplace: snapshot.marketplace,
    date: toIso(snapshot.date),
    metrics: toPublicAdsMetrics(snapshot),
    updatedAt: toIso(snapshot.updatedAt),
  });
}

function toPublicAdCampaignSnapshot(
  snapshot: PortableDataBundle["analytics"]["dailyAdCampaignSnapshots"][number],
  refs: ReturnType<typeof buildExportRefs>,
): JsonObject {
  return clean({
    marketplaceAccountRef: accountRef(refs, snapshot.marketplaceAccountId),
    marketplace: snapshot.marketplace,
    marketplaceCampaignId: snapshot.campaignId,
    campaignName: snapshot.campaignName,
    status: snapshot.status,
    date: toIso(snapshot.date),
    strategy: snapshot.strategy,
    budget: snapshot.budget,
    targets: clean({
      acos: snapshot.acosTarget,
      roas: snapshot.roasTarget,
    }),
    metrics: clean({
      ...toPublicAdsMetrics(snapshot),
      unitsQuantity: snapshot.unitsQuantity,
      organicUnitsQuantity: snapshot.organicUnitsQuantity,
      organicItemsQuantity: snapshot.organicItemsQuantity,
      advertisingItemsQuantity: snapshot.advertisingItemsQuantity,
    }),
    updatedAt: toIso(snapshot.updatedAt),
  });
}

function toPublicAdItemSnapshot(
  snapshot: PortableDataBundle["analytics"]["dailyAdItemSnapshots"][number],
  refs: ReturnType<typeof buildExportRefs>,
): JsonObject {
  return clean({
    marketplaceAccountRef: accountRef(refs, snapshot.marketplaceAccountId),
    itemRef: itemRefByMarketplaceId(
      refs,
      snapshot.marketplaceAccountId,
      snapshot.itemId,
    ),
    marketplaceItemId: snapshot.itemId,
    marketplaceCampaignId: snapshot.campaignId,
    marketplace: snapshot.marketplace,
    date: toIso(snapshot.date),
    metrics: clean({
      ...toPublicAdsMetrics(snapshot),
      unitsQuantity: snapshot.unitsQuantity,
      organicUnitsQuantity: snapshot.organicUnitsQuantity,
      organicItemsQuantity: snapshot.organicItemsQuantity,
      advertisingItemsQuantity: snapshot.advertisingItemsQuantity,
    }),
    updatedAt: toIso(snapshot.updatedAt),
  });
}

function toPublicAdsMetrics(value: {
  adSpend: number;
  clicks: number;
  prints: number;
  ctr: number;
  cpc: number;
  acos: number;
  roas: number;
  cvr?: number;
  directAmount: number;
  indirectAmount: number;
  totalAmount: number;
  organicUnitsAmount: number;
  sov?: number;
}): JsonObject {
  return clean({
    adSpend: value.adSpend,
    clicks: value.clicks,
    impressions: value.prints,
    ctr: value.ctr,
    cpc: value.cpc,
    acos: value.acos,
    roas: value.roas,
    cvr: value.cvr,
    directRevenue: value.directAmount,
    indirectRevenue: value.indirectAmount,
    totalRevenue: value.totalAmount,
    organicUnitsAmount: value.organicUnitsAmount,
    shareOfVoice: value.sov,
  });
}

function toPublicSupportTicket(
  ticket: PortableDataBundle["support"]["tickets"][number],
  index: number,
): JsonObject {
  return clean({
    ticketRef: `support_ticket_${index + 1}`,
    status: ticket.status,
    reason: ticket.reason,
    subject: ticket.subject,
    description: ticket.description,
    chat: {
      lockedForUser: ticket.userChatLocked,
      userMessagesRemaining: ticket.userMessagesRemaining,
      lastReadByUserAt: toIso(ticket.lastReadByUserAt),
      lastReadBySupportAt: toIso(ticket.lastReadByAdminAt),
      lastUserMessageAt: toIso(ticket.lastUserMessageAt),
      lastSupportMessageAt: toIso(ticket.lastAdminMessageAt),
    },
    messages: ticket.messages.map((message, index) =>
      clean({
        messageRef: `support_message_${index + 1}`,
        authorType: message.authorType,
        body: message.body,
        visibleToUser: message.visibleToUser,
        createdAt: toIso(message.createdAt),
      }),
    ),
    attachments: ticket.attachments.map((attachment) =>
      clean({
        uploadedByType: attachment.uploadedByType,
        fileName: attachment.fileName,
        contentType: attachment.contentType,
        sizeBytes: attachment.sizeBytes,
        createdAt: toIso(attachment.createdAt),
      }),
    ),
    statusHistory: ticket.history.map((history) => ({
      fromStatus: history.fromStatus,
      toStatus: history.toStatus,
      changedAt: toIso(history.createdAt),
    })),
    createdAt: toIso(ticket.createdAt),
    updatedAt: toIso(ticket.updatedAt),
    closedAt: toIso(ticket.closedAt),
  });
}

function toPublicAuthChallengeType(type: string): string {
  const map: Record<string, string> = {
    EMAIL_VERIFICATION: "email_verification",
    LOGIN_CHALLENGE: "login_verification",
    PASSWORD_RESET: "password_reset",
    EMAIL_CHANGE: "email_change",
  };

  return map[type] ?? type.toLowerCase();
}

function countBy<T>(
  rows: T[],
  keyGetter: (row: T) => string | null | undefined,
): Record<string, number> {
  return rows.reduce<Record<string, number>>((acc, row) => {
    const key = keyGetter(row);
    if (!key) return acc;
    acc[key] = (acc[key] ?? 0) + 1;
    return acc;
  }, {});
}

function latestIso(values: Array<Date | null | undefined>): string | null {
  const timestamps = values
    .filter((value): value is Date => Boolean(value))
    .map((value) => value.getTime());
  if (timestamps.length === 0) return null;
  return new Date(Math.max(...timestamps)).toISOString();
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function numberValue(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string" || !value.trim()) return undefined;

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function toIso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

function clean(value: JsonObject): JsonObject {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  );
}
