import * as assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import {
  BillingInterval,
  BillingPlan,
  CaktoOrphanPaymentStatus,
  SubscriptionStatus,
} from "@prisma/client";
import { BillingService } from "@orbmetrics/core/billing/billing.service";
import { BillingRepository } from "@orbmetrics/core/billing/billing.repository";
import type { IBillingRepository } from "@orbmetrics/core/billing/interfaces/i-billing.repository";
import type { ICaktoBillingGateway } from "@orbmetrics/core/billing/interfaces/i-cakto-billing.gateway";
import type { IBillingOperationLock } from "@orbmetrics/core/billing/interfaces/i-billing-operation-lock";
import { BillingOperationLockService } from "@orbmetrics/core/billing/billing-operation-lock.service";
import { CaktoBillingGateway } from "@orbmetrics/core/billing/cakto-billing.gateway";
import type { CacheService } from "@orbmetrics/core/cache/cache.service";
import type { PrismaService } from "@orbmetrics/core/prisma/prisma.service";
import type { MarketplaceAccountService } from "@orbmetrics/core/marketplace-accounts/marketplace-account.service";

const NOW = new Date("2026-07-17T15:00:00.000Z");

function subscription(overrides: Record<string, unknown> = {}) {
  return {
    id: "subscription-1",
    userId: "user-1",
    plan: BillingPlan.PRO,
    billingInterval: BillingInterval.MONTHLY,
    status: SubscriptionStatus.TRIALING,
    trialStartedAt: NOW,
    trialEndsAt: new Date("2026-08-01T15:00:00.000Z"),
    accessEndsAt: null,
    affiliateCodeId: null,
    checkoutReference: "orb_checkout-1",
    caktoSubscriptionId: null,
    caktoCustomerEmail: null,
    caktoLastOrderId: null,
    paymentMethod: null,
    lastPaymentAt: null,
    canceledAt: null,
    pendingProviderOperation: null,
    pendingProviderPayload: null,
    providerSyncAttemptCount: 0,
    providerSyncStartedAt: null,
    providerSyncNextAttemptAt: null,
    providerSyncError: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function webhookEvent(
  event: string,
  data: Record<string, unknown>,
  overrides: Record<string, unknown> = {},
) {
  return {
    id: "webhook-event-1",
    externalEventKey: `${event}:event-1`,
    eventType: event,
    orderId: typeof data.id === "string" ? data.id : null,
    subscriptionId:
      typeof data.subscription === "string" ? data.subscription : null,
    payload: { event, data },
    processingStatus: "processing",
    processingAttemptCount: 1,
    processingStartedAt: NOW,
    nextProcessingAttemptAt: NOW,
    processingError: null,
    processedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function gateway(overrides: Record<string, unknown> = {}) {
  return {
    isConfigured: () => false,
    ...overrides,
  } as unknown as ICaktoBillingGateway;
}

function operationLock(): IBillingOperationLock {
  return {
    runExclusive: async <T>(_userId: string, operation: () => Promise<T>) =>
      operation(),
  };
}

function marketplaceAccounts(overrides: Record<string, unknown> = {}) {
  return {
    reconcileBillingAccess: async () => ({
      suspendedAccounts: 0,
      reactivatedAccounts: 0,
      reconnectRequiredAccounts: 0,
    }),
    ...overrides,
  } as unknown as MarketplaceAccountService;
}

function createBillingService(
  repository: IBillingRepository,
  billingGateway: ICaktoBillingGateway = gateway(),
  lock: IBillingOperationLock = operationLock(),
  marketplaceAccountService: MarketplaceAccountService = marketplaceAccounts(),
): BillingService {
  const legacyRepository = repository as unknown as {
    beginWebhookEvent?: (input: Record<string, unknown>) => Promise<boolean>;
    findForWebhook?: (input: Record<string, unknown>) => Promise<ReturnType<typeof subscription> | null>;
    finishWebhookEvent?: (id: string) => Promise<void>;
    applyWebhookMutation?: (
      id: string,
      mutation: Record<string, unknown>,
    ) => Promise<void>;
    claimPendingWebhookEvents?: () => Promise<Record<string, unknown>[]>;
    findWebhookSubscriptionCandidates?: (
      input: Record<string, unknown>,
    ) => Promise<Record<string, unknown>>;
    scheduleProviderOperation?: (input: Record<string, unknown>) => Promise<boolean>;
    claimProviderOperation?: () => Promise<ReturnType<typeof subscription> | null>;
    claimDueProviderOperations?: () => Promise<ReturnType<typeof subscription>[]>;
    completeProviderOperation?: (input: Record<string, unknown>) => Promise<boolean>;
    rescheduleProviderOperation?: (input: Record<string, unknown>) => Promise<void>;
    rescheduleWebhookEvent?: (input: Record<string, unknown>) => Promise<void>;
  };
  const queuedWebhookEvents: Record<string, unknown>[] = [];
  let pendingProviderOperation: {
    subscriptionId: string;
    operation: string;
    payload: Record<string, unknown>;
  } | null = null;
  const repositoryWithLifecycleDefaults = {
    getBillingConfiguration: async () => null,
    expireSubscriptions: async () => ({
      expiredSubscriptions: 0,
      pastDueSubscriptions: 0,
    }),
    ...repository,
    beginWebhookEvent: async (input: Record<string, unknown>) => {
      const accepted = legacyRepository.beginWebhookEvent
        ? await legacyRepository.beginWebhookEvent(input)
        : true;
      if (accepted) {
        queuedWebhookEvents.push({
          id: `webhook-${queuedWebhookEvents.length + 1}`,
          ...input,
          processingStatus: "processing",
          processingAttemptCount: 1,
          processingStartedAt: NOW,
          nextProcessingAttemptAt: NOW,
          processingError: null,
          processedAt: null,
          createdAt: NOW,
          updatedAt: NOW,
        });
      }
      return accepted;
    },
    claimPendingWebhookEvents: legacyRepository.claimPendingWebhookEvents
      ? () => legacyRepository.claimPendingWebhookEvents!()
      : async () => queuedWebhookEvents.splice(0),
    finishWebhookEvent: async (id: string) => {
      await legacyRepository.finishWebhookEvent?.(id);
    },
    rescheduleWebhookEvent: legacyRepository.rescheduleWebhookEvent
      ? (input: Record<string, unknown>) =>
          legacyRepository.rescheduleWebhookEvent!(input)
      : async () => undefined,
    findWebhookSubscriptionCandidates:
      legacyRepository.findWebhookSubscriptionCandidates
        ? (input: Record<string, unknown>) =>
            legacyRepository.findWebhookSubscriptionCandidates!(input)
        : async (input: Record<string, unknown>) => {
            const matched = legacyRepository.findForWebhook
              ? await legacyRepository.findForWebhook(input)
              : null;
            return {
              byCheckoutReference: input.checkoutReference ? matched : null,
              byCaktoSubscriptionId: input.caktoSubscriptionId ? matched : null,
              byCustomerEmail:
                !input.checkoutReference && !input.caktoSubscriptionId && matched
                  ? [matched]
                  : [],
            };
          },
    scheduleProviderOperation: legacyRepository.scheduleProviderOperation
      ? (input: Record<string, unknown>) =>
          legacyRepository.scheduleProviderOperation!(input)
      : async (input: {
          subscriptionId: string;
          operation: string;
          payload: Record<string, unknown>;
        }) => {
          if (pendingProviderOperation) return false;
          pendingProviderOperation = input;
          return true;
        },
    claimProviderOperation: legacyRepository.claimProviderOperation
      ? () => legacyRepository.claimProviderOperation!()
      : async () => {
          if (!pendingProviderOperation) return null;
          return subscription({
            id: pendingProviderOperation.subscriptionId,
            status: SubscriptionStatus.ACTIVE,
            pendingProviderOperation: pendingProviderOperation.operation,
            pendingProviderPayload: pendingProviderOperation.payload,
            providerSyncAttemptCount: 1,
            providerSyncStartedAt: NOW,
            providerSyncNextAttemptAt: NOW,
          });
        },
    claimDueProviderOperations: legacyRepository.claimDueProviderOperations
      ? () => legacyRepository.claimDueProviderOperations!()
      : async () => [],
    completeProviderOperation: legacyRepository.completeProviderOperation
      ? (input: Record<string, unknown>) =>
          legacyRepository.completeProviderOperation!(input)
      : async (input: {
          subscriptionId: string;
          mutation: Record<string, unknown>;
        }) => {
          await legacyRepository.applyWebhookMutation?.(
            input.subscriptionId,
            input.mutation,
          );
          pendingProviderOperation = null;
          return true;
        },
    rescheduleProviderOperation: legacyRepository.rescheduleProviderOperation
      ? (input: Record<string, unknown>) =>
          legacyRepository.rescheduleProviderOperation!(input)
      : async () => undefined,
  } as unknown as IBillingRepository;

  return new BillingService(
    repositoryWithLifecycleDefaults,
    billingGateway,
    lock,
    marketplaceAccountService,
    { getUsage: async () => ({ used: 0, ready: false }) } as never,
  );
}

async function deliverCaktoWebhook(
  service: BillingService,
  payload: Parameters<BillingService["processCaktoWebhook"]>[0],
) {
  const receipt = await service.processCaktoWebhook(payload);
  await service.processPendingCaktoWebhooks();
  return receipt;
}

describe("BILLING-001 | trial e webhooks Cakto", () => {
  const originalSecret = process.env.CAKTO_WEBHOOK_SECRET;
  const originalScaleOffer = process.env.CAKTO_OFFER_SCALE_ID;
  const originalScaleAnnualOffer = process.env.CAKTO_OFFER_SCALE_ANNUAL_ID;
  const originalClientId = process.env.CAKTO_CLIENT_ID;
  const originalClientSecret = process.env.CAKTO_CLIENT_SECRET;
  const originalProCheckout = process.env.CAKTO_CHECKOUT_PRO_URL;
  const originalProAnnualCheckout = process.env.CAKTO_CHECKOUT_PRO_ANNUAL_URL;
  const originalPaidModeActivation = process.env.BILLING_ACTIVATE_PAID_MODE;
  const originalAutoRefund = process.env.CAKTO_AUTO_REFUND_ORPHAN_PAYMENTS;
  const originalRefundGrace = process.env.CAKTO_ORPHAN_REFUND_GRACE_MINUTES;

  afterEach(() => {
    mock.timers.reset();
    mock.restoreAll();
    if (originalSecret === undefined) delete process.env.CAKTO_WEBHOOK_SECRET;
    else process.env.CAKTO_WEBHOOK_SECRET = originalSecret;
    if (originalScaleOffer === undefined) delete process.env.CAKTO_OFFER_SCALE_ID;
    else process.env.CAKTO_OFFER_SCALE_ID = originalScaleOffer;
    if (originalScaleAnnualOffer === undefined) {
      delete process.env.CAKTO_OFFER_SCALE_ANNUAL_ID;
    } else {
      process.env.CAKTO_OFFER_SCALE_ANNUAL_ID = originalScaleAnnualOffer;
    }
    if (originalClientId === undefined) delete process.env.CAKTO_CLIENT_ID;
    else process.env.CAKTO_CLIENT_ID = originalClientId;
    if (originalClientSecret === undefined) delete process.env.CAKTO_CLIENT_SECRET;
    else process.env.CAKTO_CLIENT_SECRET = originalClientSecret;
    if (originalProCheckout === undefined) delete process.env.CAKTO_CHECKOUT_PRO_URL;
    else process.env.CAKTO_CHECKOUT_PRO_URL = originalProCheckout;
    if (originalProAnnualCheckout === undefined) {
      delete process.env.CAKTO_CHECKOUT_PRO_ANNUAL_URL;
    } else {
      process.env.CAKTO_CHECKOUT_PRO_ANNUAL_URL = originalProAnnualCheckout;
    }
    if (originalPaidModeActivation === undefined) {
      delete process.env.BILLING_ACTIVATE_PAID_MODE;
    } else {
      process.env.BILLING_ACTIVATE_PAID_MODE = originalPaidModeActivation;
    }
    if (originalAutoRefund === undefined) {
      delete process.env.CAKTO_AUTO_REFUND_ORPHAN_PAYMENTS;
    } else {
      process.env.CAKTO_AUTO_REFUND_ORPHAN_PAYMENTS = originalAutoRefund;
    }
    if (originalRefundGrace === undefined) {
      delete process.env.CAKTO_ORPHAN_REFUND_GRACE_MINUTES;
    } else {
      process.env.CAKTO_ORPHAN_REFUND_GRACE_MINUTES = originalRefundGrace;
    }
  });

  it("cria exatamente 15 dias de trial e atribui o afiliado ativo", async () => {
    mock.timers.enable({ apis: ["Date"], now: NOW });
    let trialInput: Record<string, unknown> | undefined;
    const repository = {
      findAffiliateByCode: async () => ({ id: "affiliate-1" }),
      findUserCreatedAt: async () => NOW,
      ensureTrial: async (input: Record<string, unknown>) => {
        trialInput = input;
        return subscription();
      },
    } as unknown as IBillingRepository;
    const service = createBillingService(repository, gateway(), operationLock());

    await service.startTrial({
      userId: "user-1",
      plan: BillingPlan.START,
      billingInterval: BillingInterval.ANNUAL,
      affiliateCode: " parceiro10 ",
    });

    assert.equal(trialInput?.affiliateCodeId, "affiliate-1");
    assert.equal(trialInput?.billingInterval, BillingInterval.ANNUAL);
    assert.equal((trialInput?.trialStartedAt as Date).toISOString(), NOW.toISOString());
    assert.equal(
      (trialInput?.trialEndsAt as Date).toISOString(),
      "2026-08-01T15:00:00.000Z",
    );
  });

  it("nega o acesso assim que o trial termina", async () => {
    mock.timers.enable({ apis: ["Date"], now: NOW });
    process.env.BILLING_ACTIVATE_PAID_MODE = "false";
    const repository = {
      getBillingConfiguration: async () => ({
        id: "orbmetrics",
        paidModeActivatedAt: new Date("2026-07-01T12:00:00.000Z"),
        createdAt: NOW,
        updatedAt: NOW,
      }),
      findSubscriptionByUserId: async () =>
        subscription({ trialEndsAt: new Date("2026-07-17T14:59:59.999Z") }),
    } as unknown as IBillingRepository;
    const service = createBillingService(repository, gateway(), operationLock());
    await service.onModuleInit();

    const access = await service.getAccess("user-1");

    assert.equal(access.allowed, false);
    assert.equal(access.billingMode, "PAID");
    assert.equal(access.status, SubscriptionStatus.EXPIRED);
    assert.equal(access.daysRemaining, 0);
  });

  it("mantém o beta aberto mesmo quando a data antiga do trial já passou", async () => {
    mock.timers.enable({ apis: ["Date"], now: NOW });
    process.env.BILLING_ACTIVATE_PAID_MODE = "false";
    const repository = {
      getBillingConfiguration: async () => ({
        id: "orbmetrics",
        paidModeActivatedAt: null,
        createdAt: NOW,
        updatedAt: NOW,
      }),
      findSubscriptionByUserId: async () =>
        subscription({ trialEndsAt: new Date("2026-07-01T00:00:00.000Z") }),
    } as unknown as IBillingRepository;
    const service = createBillingService(repository, gateway(), operationLock());
    await service.onModuleInit();

    const access = await service.getAccess("user-1");

    assert.equal(access.allowed, true);
    assert.equal(access.billingMode, "BETA");
    assert.equal(access.daysRemaining, 0);
  });

  it("expira assinaturas e reconcilia os marketplaces quando o modo pago está ativo", async () => {
    mock.timers.enable({ apis: ["Date"], now: NOW });
    let expirationInput: { now: Date; userId?: string } | undefined;
    let marketplaceInput: { now: Date; userId?: string } | undefined;
    const repository = {
      getBillingConfiguration: async () => ({
        id: "orbmetrics",
        paidModeActivatedAt: new Date("2026-07-01T12:00:00.000Z"),
        createdAt: NOW,
        updatedAt: NOW,
      }),
      expireSubscriptions: async (input: { now: Date; userId?: string }) => {
        expirationInput = input;
        return { expiredSubscriptions: 1, pastDueSubscriptions: 2 };
      },
    } as unknown as IBillingRepository;
    const service = createBillingService(
      repository,
      gateway(),
      operationLock(),
      marketplaceAccounts({
        reconcileBillingAccess: async (input: {
          now: Date;
          userId?: string;
        }) => {
          marketplaceInput = input;
          return {
            suspendedAccounts: 3,
            reactivatedAccounts: 1,
            reconnectRequiredAccounts: 1,
          };
        },
      }),
    );

    const result = await service.reconcileMarketplaceAccess("user-1");

    assert.equal(result.skipped, false);
    assert.equal(result.expiredSubscriptions, 1);
    assert.equal(result.pastDueSubscriptions, 2);
    assert.equal(result.suspendedAccounts, 3);
    assert.equal(result.reactivatedAccounts, 1);
    assert.equal(result.reconnectRequiredAccounts, 1);
    assert.equal(expirationInput?.userId, "user-1");
    assert.equal(marketplaceInput?.userId, "user-1");
    assert.equal(expirationInput?.now.toISOString(), NOW.toISOString());
    assert.equal(marketplaceInput?.now.toISOString(), NOW.toISOString());
  });

  it("não suspende marketplaces enquanto a OrbMetrics está em beta", async () => {
    let expirationCalled = false;
    let marketplaceCalled = false;
    const repository = {
      getBillingConfiguration: async () => null,
      expireSubscriptions: async () => {
        expirationCalled = true;
        return { expiredSubscriptions: 0, pastDueSubscriptions: 0 };
      },
    } as unknown as IBillingRepository;
    const service = createBillingService(
      repository,
      gateway(),
      operationLock(),
      marketplaceAccounts({
        reconcileBillingAccess: async () => {
          marketplaceCalled = true;
          return {
            suspendedAccounts: 0,
            reactivatedAccounts: 0,
            reconnectRequiredAccounts: 0,
          };
        },
      }),
    );

    const result = await service.reconcileMarketplaceAccess("user-1");

    assert.equal(result.skipped, true);
    assert.equal(expirationCalled, false);
    assert.equal(marketplaceCalled, false);
  });

  it("ativa o modo pago com 15 dias e delega a idempotência ao banco", async () => {
    mock.timers.enable({ apis: ["Date"], now: NOW });
    process.env.BILLING_ACTIVATE_PAID_MODE = "true";
    const activationInputs: Array<{
      activatedAt: Date;
      trialEndsAt: Date;
      eligibleStatuses: SubscriptionStatus[];
    }> = [];
    const repository = {
      activatePaidMode: async (input: {
        activatedAt: Date;
        trialEndsAt: Date;
        eligibleStatuses: SubscriptionStatus[];
      }) => {
        activationInputs.push(input);
        return {
          configuration: {
            id: "orbmetrics",
            paidModeActivatedAt: NOW,
            createdAt: NOW,
            updatedAt: NOW,
          },
          activatedNow: activationInputs.length === 1,
          trialSubscriptionsUpdated: activationInputs.length === 1 ? 3 : 0,
        };
      },
    } as unknown as IBillingRepository;
    const service = createBillingService(repository, gateway(), operationLock());

    await service.onModuleInit();
    await service.activatePaidModeIfRequested();

    assert.equal(activationInputs.length, 2);
    assert.equal(activationInputs[0]?.activatedAt.toISOString(), NOW.toISOString());
    assert.equal(
      activationInputs[0]?.trialEndsAt.toISOString(),
      "2026-08-01T15:00:00.000Z",
    );
    assert.deepEqual(activationInputs[0]?.eligibleStatuses, [
      SubscriptionStatus.TRIALING,
      SubscriptionStatus.EXPIRED,
      SubscriptionStatus.PAST_DUE,
    ]);
  });

  it("rejeita valor inválido no gatilho operacional", async () => {
    process.env.BILLING_ACTIVATE_PAID_MODE = "yes";
    const service = createBillingService(
      {} as IBillingRepository,
      gateway(),
      operationLock(),
    );

    await assert.rejects(service.onModuleInit(), /deve ser true ou false/);
  });

  it("persiste a ativação e reinicia os trials somente na primeira transação", async () => {
    let paidModeActivatedAt: Date | null = null;
    let trialUpdateCalls = 0;
    let trialUpdateWhere: Record<string, unknown> | undefined;
    const configuration = () => ({
      id: "orbmetrics",
      paidModeActivatedAt,
      createdAt: NOW,
      updatedAt: NOW,
    });
    const transaction = {
      billingConfiguration: {
        upsert: async () => configuration(),
        updateMany: async () => {
          if (paidModeActivatedAt) return { count: 0 };
          paidModeActivatedAt = NOW;
          return { count: 1 };
        },
        findUniqueOrThrow: async () => configuration(),
      },
      userSubscription: {
        updateMany: async (input: { where: Record<string, unknown> }) => {
          trialUpdateCalls += 1;
          trialUpdateWhere = input.where;
          return { count: 4 };
        },
      },
    };
    const prisma = {
      $transaction: async (
        operation: (client: typeof transaction) => Promise<unknown>,
      ) => operation(transaction),
    } as unknown as PrismaService;
    const repository = new BillingRepository(prisma);
    const input = {
      activatedAt: NOW,
      trialEndsAt: new Date("2026-08-01T15:00:00.000Z"),
      eligibleStatuses: [
        SubscriptionStatus.TRIALING,
        SubscriptionStatus.EXPIRED,
        SubscriptionStatus.PAST_DUE,
      ],
    };

    const first = await repository.activatePaidMode(input);
    const second = await repository.activatePaidMode(input);

    assert.equal(first.activatedNow, true);
    assert.equal(first.trialSubscriptionsUpdated, 4);
    assert.equal(second.activatedNow, false);
    assert.equal(second.trialSubscriptionsUpdated, 0);
    assert.equal(trialUpdateCalls, 1);
    assert.deepEqual(trialUpdateWhere?.status, {
      in: [
        SubscriptionStatus.TRIALING,
        SubscriptionStatus.EXPIRED,
        SubscriptionStatus.PAST_DUE,
      ],
    });
    assert.equal(trialUpdateWhere?.lastPaymentAt, null);
    assert.equal(trialUpdateWhere?.caktoSubscriptionId, null);
  });

  it("processa compra aprovada uma vez e libera 30 dias", async () => {
    mock.timers.enable({ apis: ["Date"], now: NOW });
    process.env.CAKTO_WEBHOOK_SECRET = "webhook-secret";
    let mutation: Record<string, unknown> | undefined;
    let finished = false;
    let reconciledUserId: string | undefined;
    const repository = {
      getBillingConfiguration: async () => ({
        id: "orbmetrics",
        paidModeActivatedAt: new Date("2026-07-01T12:00:00.000Z"),
        createdAt: NOW,
        updatedAt: NOW,
      }),
      beginWebhookEvent: async () => true,
      findForWebhook: async () => subscription(),
      applyWebhookMutation: async (_id: string, input: Record<string, unknown>) => {
        mutation = input;
      },
      finishWebhookEvent: async () => {
        finished = true;
      },
    } as unknown as IBillingRepository;
    const service = createBillingService(
      repository,
      gateway(),
      operationLock(),
      marketplaceAccounts({
        reconcileBillingAccess: async (input: { userId?: string }) => {
          reconciledUserId = input.userId;
          return {
            suspendedAccounts: 0,
            reactivatedAccounts: 1,
            reconnectRequiredAccounts: 0,
          };
        },
      }),
    );

    const result = await deliverCaktoWebhook(service, {
      event: "purchase_approved",
      secret: "webhook-secret",
      data: {
        id: "order-1",
        sck: "orb_checkout-1",
        paidAt: NOW.toISOString(),
        subscription: "cakto-subscription-1",
        paymentMethod: "pix_automatic",
        couponCode: "DESCONTO-CAKTO",
        customer: { email: "seller@orbmetrics.example" },
      },
    });

    assert.deepEqual(result, { duplicate: false });
    assert.equal(mutation?.status, SubscriptionStatus.ACTIVE);
    assert.equal(mutation?.caktoSubscriptionId, "cakto-subscription-1");
    assert.equal(mutation?.paymentMethod, "pix_automatic");
    assert.equal("couponCode" in (mutation ?? {}), false);
    assert.equal(
      (mutation?.accessEndsAt as Date).toISOString(),
      "2026-08-16T15:00:00.000Z",
    );
    assert.equal(finished, true);
    assert.equal(reconciledUserId, "user-1");
  });

  it("consulta o pedido quando uma compra aprovada não traz paidAt", async () => {
    process.env.CAKTO_WEBHOOK_SECRET = "webhook-secret";
    let mutation: Record<string, unknown> | undefined;
    const repository = {
      findForWebhook: async () => subscription(),
      applyWebhookMutation: async (_id: string, input: Record<string, unknown>) => {
        mutation = input;
      },
    } as unknown as IBillingRepository;
    const service = createBillingService(
      repository,
      gateway({
        retrieveOrder: async (orderId: string) => ({
          id: orderId,
          status: "paid",
          amount: "129.90",
          paymentMethod: "pix",
          paidAt: "2026-07-17T12:00:00.000Z",
          refundedAt: null,
          chargedbackAt: null,
          canceledAt: null,
          updatedAt: "2026-07-17T12:00:01.000Z",
          subscriptionId: "cakto-subscription-1",
          checkoutReference: "orb_checkout-1",
          customerName: null,
          customerEmail: null,
          offerId: null,
        }),
      }),
    );

    await deliverCaktoWebhook(service, {
      event: "purchase_approved",
      secret: "webhook-secret",
      data: {
        id: "order-without-paid-at",
        sck: "orb_checkout-1",
        subscription: "cakto-subscription-1",
      },
    });

    assert.equal(mutation?.status, SubscriptionStatus.ACTIVE);
    assert.equal(
      (mutation?.lastPaymentAt as Date).toISOString(),
      "2026-07-17T12:00:00.000Z",
    );
  });

  it("finaliza o webhook quando apenas a reconciliação de marketplaces falha", async () => {
    process.env.CAKTO_WEBHOOK_SECRET = "webhook-secret";
    let finished = false;
    let rescheduled = false;
    let reconcileAttempts = 0;
    const repository = {
      getBillingConfiguration: async () => ({
        id: "orbmetrics",
        paidModeActivatedAt: new Date("2026-07-01T12:00:00.000Z"),
        createdAt: NOW,
        updatedAt: NOW,
      }),
      findForWebhook: async () => subscription(),
      applyWebhookMutation: async () => undefined,
      finishWebhookEvent: async () => {
        finished = true;
      },
      rescheduleWebhookEvent: async () => {
        rescheduled = true;
      },
    } as unknown as IBillingRepository;
    const service = createBillingService(
      repository,
      gateway(),
      operationLock(),
      marketplaceAccounts({
        reconcileBillingAccess: async () => {
          reconcileAttempts += 1;
          if (reconcileAttempts === 1) {
            throw new Error("marketplace update temporarily unavailable");
          }
          return {
            suspendedAccounts: 0,
            reactivatedAccounts: 1,
            reconnectRequiredAccounts: 0,
          };
        },
      }),
    );

    await service.processCaktoWebhook({
      event: "purchase_approved",
      secret: "webhook-secret",
      data: {
        id: "order-reconcile-failure",
        sck: "orb_checkout-1",
        subscription: "cakto-subscription-1",
        paidAt: NOW.toISOString(),
      },
    });
    const batch = await service.processPendingCaktoWebhooks();

    assert.equal(batch.processed, 1);
    assert.equal(batch.deferred, 0);
    assert.equal(finished, true);
    assert.equal(rescheduled, false);
    assert.equal(reconcileAttempts, 1);

    const cronResult = await service.reconcileMarketplaceAccess("user-1");
    assert.equal(cronResult.reactivatedAccounts, 1);
    assert.equal(reconcileAttempts, 2);
  });

  it("confirma o recebimento antes da mutação e reprocessa falha transitória internamente", async () => {
    process.env.CAKTO_WEBHOOK_SECRET = "webhook-secret";
    const event = webhookEvent("purchase_approved", {
      id: "order-retry",
      sck: "orb_checkout-1",
      subscription: "cakto-subscription-1",
      paidAt: NOW.toISOString(),
    });
    let mutationAttempts = 0;
    let claims = 0;
    let finished = false;
    const reschedules: Record<string, unknown>[] = [];
    const repository = {
      beginWebhookEvent: async () => true,
      claimPendingWebhookEvents: async () => {
        claims += 1;
        if (claims === 1) return [event];
        if (claims === 2) {
          return [{ ...event, processingAttemptCount: 2 }];
        }
        return [];
      },
      findWebhookSubscriptionCandidates: async () => ({
        byCheckoutReference: subscription(),
        byCaktoSubscriptionId: subscription(),
        byCustomerEmail: [],
      }),
      applyWebhookMutation: async () => {
        mutationAttempts += 1;
        if (mutationAttempts === 1) throw new Error("database temporarily unavailable");
      },
      rescheduleWebhookEvent: async (input: Record<string, unknown>) => {
        reschedules.push(input);
      },
      finishWebhookEvent: async () => {
        finished = true;
      },
    } as unknown as IBillingRepository;
    const service = createBillingService(repository);

    const receipt = await service.processCaktoWebhook({
      event: "purchase_approved",
      secret: "webhook-secret",
      data: {
        id: "order-retry",
        sck: "orb_checkout-1",
        subscription: "cakto-subscription-1",
      },
    });

    assert.deepEqual(receipt, { duplicate: false });
    assert.equal(mutationAttempts, 0);
    const first = await service.processPendingCaktoWebhooks();
    assert.equal(first.deferred, 1);
    assert.equal(finished, false);
    assert.equal(reschedules[0]?.manualReview, false);
    const second = await service.processPendingCaktoWebhooks();
    assert.equal(second.processed, 1);
    assert.equal(mutationAttempts, 2);
    assert.equal(finished, true);
  });

  it("envia identificadores fortes conflitantes para revisão manual sem ativar usuário", async () => {
    const event = webhookEvent("purchase_approved", {
      id: "order-conflict",
      sck: "checkout-user-a",
      subscription: "cakto-user-b",
      paidAt: NOW.toISOString(),
    });
    let mutated = false;
    let rescheduled: Record<string, unknown> | undefined;
    const repository = {
      claimPendingWebhookEvents: async () => [event],
      findWebhookSubscriptionCandidates: async () => ({
        byCheckoutReference: subscription({ id: "subscription-a", userId: "user-a" }),
        byCaktoSubscriptionId: subscription({ id: "subscription-b", userId: "user-b" }),
        byCustomerEmail: [],
      }),
      applyWebhookMutation: async () => {
        mutated = true;
      },
      rescheduleWebhookEvent: async (input: Record<string, unknown>) => {
        rescheduled = input;
      },
    } as unknown as IBillingRepository;
    const service = createBillingService(repository);

    const result = await service.processPendingCaktoWebhooks();

    assert.equal(result.manualReview, 1);
    assert.equal(rescheduled?.manualReview, true);
    assert.equal(mutated, false);
  });

  it("usa o mesmo lock de usuário no processamento do webhook", async () => {
    const event = webhookEvent("purchase_approved", {
      id: "order-locked",
      sck: "orb_checkout-1",
      subscription: "cakto-subscription-1",
      paidAt: NOW.toISOString(),
    });
    const lockedUsers: string[] = [];
    const repository = {
      claimPendingWebhookEvents: async () => [event],
      findWebhookSubscriptionCandidates: async () => ({
        byCheckoutReference: subscription(),
        byCaktoSubscriptionId: subscription(),
        byCustomerEmail: [],
      }),
      applyWebhookMutation: async () => undefined,
      finishWebhookEvent: async () => undefined,
    } as unknown as IBillingRepository;
    const lock = {
      runExclusive: async <T>(userId: string, operation: () => Promise<T>) => {
        lockedUsers.push(userId);
        return operation();
      },
    } as IBillingOperationLock;
    const service = createBillingService(repository, gateway(), lock);

    const result = await service.processPendingCaktoWebhooks();

    assert.equal(result.processed, 1);
    assert.deepEqual(lockedUsers, ["user-1"]);
  });

  it("registra pagamento aprovado sem vínculo e responde o webhook sem erro", async () => {
    mock.timers.enable({ apis: ["Date"], now: NOW });
    process.env.CAKTO_WEBHOOK_SECRET = "webhook-secret";
    process.env.CAKTO_ORPHAN_REFUND_GRACE_MINUTES = "30";
    let orphanInput: Record<string, unknown> | undefined;
    let finished = false;
    const repository = {
      beginWebhookEvent: async () => true,
      findForWebhook: async () => null,
      upsertOrphanPayment: async (input: Record<string, unknown>) => {
        orphanInput = input;
        return {
          ...input,
          id: "orphan-1",
          status: CaktoOrphanPaymentStatus.AWAITING_RECONCILIATION,
          refundAttemptCount: 0,
          lastRefundAttemptAt: null,
          recurrenceCanceledAt: null,
          refundRequestedAt: null,
          refundedAt: null,
          resolvedAt: null,
          lastError: null,
          providerOrderStatus: null,
          createdAt: NOW,
          updatedAt: NOW,
        };
      },
      finishWebhookEvent: async () => {
        finished = true;
      },
    } as unknown as IBillingRepository;
    const service = createBillingService(repository, gateway(), operationLock());

    const result = await deliverCaktoWebhook(service, {
      event: "purchase_approved",
      secret: "webhook-secret",
      data: {
        id: "orphan-order-1",
        subscription: "cakto-subscription-orphan",
        amount: "129.90",
        paidAt: NOW.toISOString(),
        customer: { name: "Cliente sem conta", email: "orphan@example.com" },
      },
    });

    assert.deepEqual(result, { duplicate: false });
    assert.equal(orphanInput?.orderId, "orphan-order-1");
    assert.equal(orphanInput?.amount, "129.90");
    assert.equal(
      (orphanInput?.refundEligibleAt as Date).toISOString(),
      "2026-07-17T15:30:00.000Z",
    );
    assert.equal(finished, true);
  });

  it("cancela a recorrência e solicita refundOrder depois da carência", async () => {
    mock.timers.enable({ apis: ["Date"], now: NOW });
    process.env.CAKTO_AUTO_REFUND_ORPHAN_PAYMENTS = "true";
    let canceledSubscription: string | undefined;
    let refundedOrder: string | undefined;
    let refundRequested = false;
    const orphan = {
      id: "orphan-1",
      orderId: "order-orphan-1",
      webhookEventKey: "purchase_approved:order-orphan-1",
      eventType: "purchase_approved",
      caktoSubscriptionId: "cakto-subscription-1",
      checkoutReference: null,
      customerName: "Cliente",
      customerEmail: "orphan@example.com",
      offerId: null,
      amount: "129.90",
      paymentMethod: "pix",
      paidAt: NOW,
      status: CaktoOrphanPaymentStatus.PROCESSING,
      providerOrderStatus: null,
      refundEligibleAt: NOW,
      refundAttemptCount: 1,
      lastRefundAttemptAt: NOW,
      recurrenceCanceledAt: null,
      refundRequestedAt: null,
      refundedAt: null,
      resolvedAt: null,
      lastError: null,
      createdAt: NOW,
      updatedAt: NOW,
    };
    const repository = {
      claimDueOrphanPayments: async () => [orphan],
      findForWebhook: async () => null,
      updateOrphanProviderDetails: async () => undefined,
      markOrphanRecurrenceCanceled: async () => undefined,
      markOrphanRefundRequested: async () => {
        refundRequested = true;
      },
    } as unknown as IBillingRepository;
    const service = createBillingService(
      repository,
      gateway({
        isConfigured: () => true,
        retrieveOrder: async () => ({
          id: orphan.orderId,
          status: "paid",
          amount: "129.90",
          paymentMethod: "pix",
          paidAt: NOW.toISOString(),
          refundedAt: null,
          subscriptionId: "cakto-subscription-1",
          checkoutReference: null,
          customerName: "Cliente",
          customerEmail: "orphan@example.com",
          offerId: null,
        }),
        cancelSubscription: async (id: string) => {
          canceledSubscription = id;
        },
        refundOrder: async (id: string) => {
          refundedOrder = id;
        },
      }),
      operationLock(),
    );

    const result = await service.processPendingOrphanRefunds();

    assert.equal(canceledSubscription, "cakto-subscription-1");
    assert.equal(refundedOrder, "order-orphan-1");
    assert.equal(refundRequested, true);
    assert.equal(result.refundRequested, 1);
    assert.equal(result.deferred, 0);
  });

  it("não considera resolvida uma renovação vinculada a assinatura cancelada", async () => {
    mock.timers.enable({ apis: ["Date"], now: NOW });
    process.env.CAKTO_AUTO_REFUND_ORPHAN_PAYMENTS = "true";
    let refunded = false;
    let resolved = false;
    const orphan = {
      id: "orphan-canceled",
      orderId: "renewal-canceled",
      webhookEventKey: "subscription_renewed:renewal-canceled",
      eventType: "subscription_renewed",
      caktoSubscriptionId: "cakto-subscription-canceled",
      checkoutReference: null,
      customerName: null,
      customerEmail: null,
      offerId: null,
      amount: "129.90",
      paymentMethod: "credit_card",
      paidAt: NOW,
      status: CaktoOrphanPaymentStatus.PROCESSING,
      providerOrderStatus: null,
      refundEligibleAt: NOW,
      refundAttemptCount: 1,
      lastRefundAttemptAt: NOW,
      recurrenceCanceledAt: null,
      refundRequestedAt: null,
      refundedAt: null,
      resolvedAt: null,
      lastError: null,
      createdAt: NOW,
      updatedAt: NOW,
    };
    const repository = {
      claimDueOrphanPayments: async () => [orphan],
      findForWebhook: async () =>
        subscription({
          status: SubscriptionStatus.CANCELED,
          caktoSubscriptionId: "cakto-subscription-canceled",
          accessEndsAt: new Date("2026-08-01T15:00:00.000Z"),
        }),
      findWebhookPayload: async () => ({
        event: "subscription_renewed",
        data: {
          id: "renewal-canceled",
          subscription: "cakto-subscription-canceled",
          paidAt: NOW.toISOString(),
        },
      }),
      resolveOrphanPayment: async () => {
        resolved = true;
        return true;
      },
      updateOrphanProviderDetails: async () => undefined,
      markOrphanRecurrenceCanceled: async () => undefined,
      markOrphanRefundRequested: async () => undefined,
    } as unknown as IBillingRepository;
    const service = createBillingService(
      repository,
      gateway({
        isConfigured: () => true,
        retrieveOrder: async () => ({
          id: orphan.orderId,
          status: "paid",
          amount: orphan.amount,
          paymentMethod: orphan.paymentMethod,
          paidAt: NOW.toISOString(),
          refundedAt: null,
          subscriptionId: orphan.caktoSubscriptionId,
          checkoutReference: null,
          customerName: null,
          customerEmail: null,
          offerId: null,
        }),
        cancelSubscription: async () => undefined,
        refundOrder: async () => {
          refunded = true;
        },
      }),
      operationLock(),
    );

    const result = await service.processPendingOrphanRefunds();

    assert.equal(resolved, false);
    assert.equal(refunded, true);
    assert.equal(result.refundRequested, 1);
  });

  it("não sobrescreve webhook terminal ao confirmar ou reagendar estorno", async () => {
    const updateWheres: Record<string, unknown>[] = [];
    const prisma = {
      caktoOrphanPayment: {
        updateMany: async (input: { where: Record<string, unknown> }) => {
          updateWheres.push(input.where);
          return { count: 0 };
        },
      },
    } as unknown as PrismaService;
    const repository = new BillingRepository(prisma);

    await repository.markOrphanRefundRequested("orphan-1", NOW);
    await repository.rescheduleOrphanPayment({
      id: "orphan-1",
      nextAttemptAt: new Date("2026-07-17T15:05:00.000Z"),
      error: "falha transitória",
      manualReview: false,
    });

    assert.deepEqual(updateWheres, [{
      id: "orphan-1",
      status: CaktoOrphanPaymentStatus.PROCESSING,
    }, {
      id: "orphan-1",
      status: CaktoOrphanPaymentStatus.PROCESSING,
    }]);
  });

  it("reivindica novamente webhook preso em processing após crash", async () => {
    const staleStartedAt = new Date("2026-07-17T14:00:00.000Z");
    const stale = webhookEvent(
      "purchase_approved",
      { id: "order-stale" },
      { processingStartedAt: staleStartedAt },
    );
    let findWhere: Record<string, unknown> | undefined;
    let updateWhere: Record<string, unknown> | undefined;
    const prisma = {
      caktoWebhookEvent: {
        findMany: async (input: { where: Record<string, unknown> }) => {
          findWhere = input.where;
          return [stale];
        },
        updateMany: async (input: { where: Record<string, unknown> }) => {
          updateWhere = input.where;
          return { count: 1 };
        },
        findUniqueOrThrow: async () => ({
          ...stale,
          processingAttemptCount: 2,
          processingStartedAt: NOW,
        }),
      },
    } as unknown as PrismaService;
    const repository = new BillingRepository(prisma);

    const claimed = await repository.claimPendingWebhookEvents({
      now: NOW,
      staleBefore: new Date("2026-07-17T14:55:00.000Z"),
      limit: 10,
    });

    assert.equal(claimed.length, 1);
    assert.equal(claimed[0]?.processingAttemptCount, 2);
    assert.match(JSON.stringify(findWhere), /processingStartedAt/);
    assert.equal(updateWhere?.id, "webhook-event-1");
  });

  it("libera um ano-calendário quando a compra aprovada é anual", async () => {
    mock.timers.enable({ apis: ["Date"], now: NOW });
    process.env.CAKTO_WEBHOOK_SECRET = "webhook-secret";
    process.env.CAKTO_OFFER_SCALE_ANNUAL_ID = "offer-scale-annual";
    let mutation: Record<string, unknown> | undefined;
    const repository = {
      beginWebhookEvent: async () => true,
      findForWebhook: async () => subscription(),
      applyWebhookMutation: async (_id: string, input: Record<string, unknown>) => {
        mutation = input;
      },
      finishWebhookEvent: async () => undefined,
    } as unknown as IBillingRepository;
    const service = createBillingService(repository, gateway(), operationLock());

    await deliverCaktoWebhook(service, {
      event: "purchase_approved",
      secret: "webhook-secret",
      data: {
        id: "order-annual",
        sck: "orb_checkout-annual",
        paidAt: NOW.toISOString(),
        subscription: "cakto-subscription-annual",
        offer: { id: "offer-scale-annual" },
      },
    });

    assert.equal(mutation?.plan, BillingPlan.SCALE);
    assert.equal(mutation?.billingInterval, BillingInterval.ANNUAL);
    assert.equal(
      (mutation?.accessEndsAt as Date).toISOString(),
      "2027-07-17T15:00:00.000Z",
    );
  });

  it("não reaplica uma entrega duplicada", async () => {
    process.env.CAKTO_WEBHOOK_SECRET = "webhook-secret";
    let mutated = false;
    const repository = {
      beginWebhookEvent: async () => false,
      applyWebhookMutation: async () => {
        mutated = true;
      },
    } as unknown as IBillingRepository;
    const service = createBillingService(repository, gateway(), operationLock());

    const result = await deliverCaktoWebhook(service, {
      event: "subscription_renewed",
      secret: "webhook-secret",
      data: { id: "renewal-1", subscription: "subscription-1" },
    });

    assert.deepEqual(result, { duplicate: true });
    assert.equal(mutated, false);
  });

  it("não libera acesso apenas porque a assinatura foi criada na Cakto", async () => {
    process.env.CAKTO_WEBHOOK_SECRET = "webhook-secret";
    let mutated = false;
    let finished = false;
    const repository = {
      beginWebhookEvent: async () => true,
      applyWebhookMutation: async () => {
        mutated = true;
      },
      finishWebhookEvent: async () => {
        finished = true;
      },
    } as unknown as IBillingRepository;
    const service = createBillingService(repository, gateway(), operationLock());

    const result = await deliverCaktoWebhook(service, {
      event: "subscription_created",
      secret: "webhook-secret",
      data: { id: "subscription-1" },
    });

    assert.deepEqual(result, { duplicate: false });
    assert.equal(mutated, false);
    assert.equal(finished, true);
  });

  it("não reduz uma vigência quando uma renovação antiga chega atrasada", async () => {
    mock.timers.enable({ apis: ["Date"], now: NOW });
    process.env.CAKTO_WEBHOOK_SECRET = "webhook-secret";
    const accessEndsAt = new Date("2026-09-01T15:00:00.000Z");
    let mutation: Record<string, unknown> | undefined;
    const repository = {
      beginWebhookEvent: async () => true,
      findForWebhook: async () =>
        subscription({
          status: SubscriptionStatus.ACTIVE,
          accessEndsAt,
          caktoSubscriptionId: "cakto-subscription-1",
        }),
      applyWebhookMutation: async (_id: string, input: Record<string, unknown>) => {
        mutation = input;
      },
      finishWebhookEvent: async () => undefined,
    } as unknown as IBillingRepository;
    const service = createBillingService(repository, gateway(), operationLock());

    await deliverCaktoWebhook(service, {
      event: "subscription_renewed",
      secret: "webhook-secret",
      data: {
        id: "renewal-old",
        subscription: "cakto-subscription-1",
        paidAt: NOW.toISOString(),
        next_payment_date: "2026-08-16T15:00:00.000Z",
      },
    });

    assert.equal(
      (mutation?.accessEndsAt as Date).toISOString(),
      accessEndsAt.toISOString(),
    );
  });

  it("usa a próxima cobrança da assinatura quando o pedido ainda traz o vencimento do ciclo pago", async () => {
    process.env.CAKTO_WEBHOOK_SECRET = "webhook-secret";
    let mutation: Record<string, unknown> | undefined;
    const repository = {
      findForWebhook: async () =>
        subscription({
          status: SubscriptionStatus.ACTIVE,
          accessEndsAt: new Date("2026-10-02T12:52:12.202Z"),
          caktoSubscriptionId: "cakto-subscription-1",
        }),
      applyWebhookMutation: async (_id: string, input: Record<string, unknown>) => {
        mutation = input;
      },
    } as unknown as IBillingRepository;
    const service = createBillingService(repository, gateway(), operationLock());

    await deliverCaktoWebhook(service, {
      event: "subscription_renewed",
      secret: "webhook-secret",
      data: {
        id: "renewal-paid-early",
        paidAt: "2026-10-02T06:58:23.632-03:00",
        due_date: "2026-10-02T09:52:12.202-03:00",
        subscription: {
          id: "cakto-subscription-1",
          next_payment_date: "2026-11-01T06:58:29.724-03:00",
        },
      },
    });

    assert.equal(mutation?.status, SubscriptionStatus.ACTIVE);
    assert.equal(
      (mutation?.accessEndsAt as Date).toISOString(),
      "2026-11-01T09:58:29.724Z",
    );
  });

  it("concede 30 dias quando a renovação paga traz a próxima cobrança ainda no ciclo anterior", async () => {
    process.env.CAKTO_WEBHOOK_SECRET = "webhook-secret";
    let mutation: Record<string, unknown> | undefined;
    const repository = {
      findForWebhook: async () =>
        subscription({
          status: SubscriptionStatus.PAST_DUE,
          accessEndsAt: new Date("2026-10-08T12:51:45.123Z"),
          lastPaymentAt: new Date("2026-09-08T12:51:45.123Z"),
          caktoSubscriptionId: "cakto-subscription-1",
        }),
      applyWebhookMutation: async (_id: string, input: Record<string, unknown>) => {
        mutation = input;
      },
    } as unknown as IBillingRepository;
    const service = createBillingService(repository, gateway(), operationLock());

    await deliverCaktoWebhook(service, {
      event: "subscription_renewed",
      secret: "webhook-secret",
      data: {
        id: "renewal-paid-before-old-due-date",
        paidAt: "2026-10-08T06:58:37.718080-03:00",
        due_date: "2026-10-08T09:51:38.745921-03:00",
        subscription_period: 2,
        subscription: {
          id: "cakto-subscription-1",
          next_payment_date: "2026-10-08T09:51:38.745921-03:00",
        },
      },
    });

    assert.equal(mutation?.status, SubscriptionStatus.ACTIVE);
    assert.equal(
      (mutation?.accessEndsAt as Date).toISOString(),
      "2026-11-07T09:58:37.718Z",
    );
  });

  it("ignora o vencimento do pedido quando a próxima cobrança da assinatura não foi informada", async () => {
    process.env.CAKTO_WEBHOOK_SECRET = "webhook-secret";
    let mutation: Record<string, unknown> | undefined;
    const repository = {
      findForWebhook: async () =>
        subscription({
          status: SubscriptionStatus.ACTIVE,
          accessEndsAt: new Date("2026-10-02T12:52:12.202Z"),
          caktoSubscriptionId: "cakto-subscription-1",
        }),
      applyWebhookMutation: async (_id: string, input: Record<string, unknown>) => {
        mutation = input;
      },
    } as unknown as IBillingRepository;
    const service = createBillingService(repository, gateway(), operationLock());

    await deliverCaktoWebhook(service, {
      event: "subscription_renewed",
      secret: "webhook-secret",
      data: {
        id: "renewal-without-next-payment",
        subscription: "cakto-subscription-1",
        paidAt: "2026-10-02T06:58:23.632-03:00",
        due_date: "2026-10-02T09:52:12.202-03:00",
      },
    });

    assert.equal(
      (mutation?.accessEndsAt as Date).toISOString(),
      "2026-11-01T09:58:23.632Z",
    );
  });

  it("não bloqueia uma vigência paga por recusa de renovação atrasada", async () => {
    mock.timers.enable({ apis: ["Date"], now: NOW });
    process.env.CAKTO_WEBHOOK_SECRET = "webhook-secret";
    let mutation: Record<string, unknown> | undefined;
    const repository = {
      beginWebhookEvent: async () => true,
      findForWebhook: async () =>
        subscription({
          status: SubscriptionStatus.ACTIVE,
          accessEndsAt: new Date("2026-08-16T15:00:00.000Z"),
          caktoSubscriptionId: "cakto-subscription-1",
        }),
      applyWebhookMutation: async (_id: string, input: Record<string, unknown>) => {
        mutation = input;
      },
      finishWebhookEvent: async () => undefined,
    } as unknown as IBillingRepository;
    const service = createBillingService(repository, gateway(), operationLock());

    await deliverCaktoWebhook(service, {
      event: "subscription_renewal_refused",
      secret: "webhook-secret",
      data: { id: "refusal-old", subscription: "cakto-subscription-1" },
    });

    assert.equal(mutation?.status, SubscriptionStatus.ACTIVE);
    assert.equal(mutation?.accessEndsAt, undefined);
  });

  it("não reativa uma assinatura cancelada por renovação atrasada", async () => {
    mock.timers.enable({ apis: ["Date"], now: NOW });
    process.env.CAKTO_WEBHOOK_SECRET = "webhook-secret";
    const accessEndsAt = new Date("2026-08-10T15:00:00.000Z");
    let mutation: Record<string, unknown> | undefined;
    const repository = {
      beginWebhookEvent: async () => true,
      findForWebhook: async () =>
        subscription({
          status: SubscriptionStatus.CANCELED,
          accessEndsAt,
          caktoSubscriptionId: "cakto-subscription-1",
        }),
      applyWebhookMutation: async (_id: string, input: Record<string, unknown>) => {
        mutation = input;
      },
      finishWebhookEvent: async () => undefined,
    } as unknown as IBillingRepository;
    const service = createBillingService(repository, gateway(), operationLock());

    await deliverCaktoWebhook(service, {
      event: "subscription_renewed",
      secret: "webhook-secret",
      data: {
        id: "renewal-old",
        subscription: "cakto-subscription-1",
        paidAt: NOW.toISOString(),
      },
    });

    assert.equal(mutation?.status, SubscriptionStatus.CANCELED);
    assert.equal(
      (mutation?.accessEndsAt as Date).toISOString(),
      accessEndsAt.toISOString(),
    );
  });

  it("não reativa assinatura reembolsada por compra antiga reprocessada", async () => {
    mock.timers.enable({ apis: ["Date"], now: NOW });
    process.env.CAKTO_WEBHOOK_SECRET = "webhook-secret";
    let mutation: Record<string, unknown> | undefined;
    const repository = {
      beginWebhookEvent: async () => true,
      findForWebhook: async () =>
        subscription({
          status: SubscriptionStatus.REFUNDED,
          accessEndsAt: NOW,
          canceledAt: NOW,
          caktoSubscriptionId: "cakto-subscription-1",
        }),
      applyWebhookMutation: async (_id: string, input: Record<string, unknown>) => {
        mutation = input;
      },
      finishWebhookEvent: async () => undefined,
    } as unknown as IBillingRepository;
    const service = createBillingService(repository);

    await deliverCaktoWebhook(service, {
      event: "purchase_approved",
      secret: "webhook-secret",
      data: {
        id: "old-order",
        subscription: "cakto-subscription-1",
        paidAt: "2026-07-16T15:00:00.000Z",
      },
    });

    assert.deepEqual(mutation, {
      status: SubscriptionStatus.REFUNDED,
      accessEndsAt: NOW,
    });
  });

  it("ignora reembolso antigo recebido depois de um pagamento mais recente", async () => {
    process.env.CAKTO_WEBHOOK_SECRET = "webhook-secret";
    const accessEndsAt = new Date("2026-08-18T12:00:00.000Z");
    let mutation: Record<string, unknown> | undefined;
    const repository = {
      findForWebhook: async () =>
        subscription({
          status: SubscriptionStatus.ACTIVE,
          accessEndsAt,
          caktoSubscriptionId: "cakto-subscription-1",
          caktoLastOrderId: "new-order",
          lastPaymentAt: new Date("2026-07-18T12:00:00.000Z"),
        }),
      applyWebhookMutation: async (_id: string, input: Record<string, unknown>) => {
        mutation = input;
      },
      markOrphanFromTerminalWebhook: async () => 0,
    } as unknown as IBillingRepository;
    const service = createBillingService(repository);

    await deliverCaktoWebhook(service, {
      event: "refund",
      secret: "webhook-secret",
      data: {
        id: "old-order",
        subscription: "cakto-subscription-1",
        refundedAt: "2026-07-17T12:00:00.000Z",
      },
    });

    assert.deepEqual(mutation, {
      status: SubscriptionStatus.ACTIVE,
      accessEndsAt,
      canceledAt: null,
    });
  });

  it("reativa uma recompra posterior ao timestamp real do reembolso", async () => {
    process.env.CAKTO_WEBHOOK_SECRET = "webhook-secret";
    let current = subscription({
      status: SubscriptionStatus.ACTIVE,
      accessEndsAt: new Date("2026-08-15T12:00:00.000Z"),
      caktoSubscriptionId: "cakto-subscription-1",
      caktoLastOrderId: "old-order",
      lastPaymentAt: new Date("2026-07-15T12:00:00.000Z"),
    });
    const repository = {
      findForWebhook: async () => current,
      applyWebhookMutation: async (_id: string, input: Record<string, unknown>) => {
        current = { ...current, ...input };
      },
      markOrphanFromTerminalWebhook: async () => 0,
    } as unknown as IBillingRepository;
    const service = createBillingService(repository);

    await deliverCaktoWebhook(service, {
      event: "refund",
      secret: "webhook-secret",
      data: {
        id: "old-order",
        subscription: "cakto-subscription-1",
        refundedAt: "2026-07-16T12:00:00.000Z",
      },
    });
    assert.equal(current.status, SubscriptionStatus.REFUNDED);
    assert.equal(
      (current.canceledAt as Date).toISOString(),
      "2026-07-16T12:00:00.000Z",
    );

    await deliverCaktoWebhook(service, {
      event: "purchase_approved",
      secret: "webhook-secret",
      data: {
        id: "new-order",
        subscription: "cakto-subscription-1",
        paidAt: "2026-07-17T12:00:00.000Z",
      },
    });

    assert.equal(current.status, SubscriptionStatus.ACTIVE);
    assert.equal(current.caktoLastOrderId, "new-order");
    assert.equal(current.canceledAt, null);
  });

  it("consulta a Cakto quando o reembolso não traz timestamp causal", async () => {
    process.env.CAKTO_WEBHOOK_SECRET = "webhook-secret";
    let retrievedOrderId: string | undefined;
    let mutation: Record<string, unknown> | undefined;
    const repository = {
      findForWebhook: async () =>
        subscription({
          status: SubscriptionStatus.ACTIVE,
          caktoSubscriptionId: "cakto-subscription-1",
          caktoLastOrderId: "order-without-time",
          lastPaymentAt: new Date("2026-07-15T12:00:00.000Z"),
        }),
      applyWebhookMutation: async (_id: string, input: Record<string, unknown>) => {
        mutation = input;
      },
      markOrphanFromTerminalWebhook: async () => 0,
    } as unknown as IBillingRepository;
    const service = createBillingService(
      repository,
      gateway({
        retrieveOrder: async (orderId: string) => {
          retrievedOrderId = orderId;
          return {
            id: orderId,
            status: "refunded",
            amount: "129.90",
            paymentMethod: "pix",
            paidAt: "2026-07-15T12:00:00.000Z",
            refundedAt: "2026-07-16T12:00:00.000Z",
            chargedbackAt: null,
            canceledAt: null,
            updatedAt: "2026-07-16T12:00:00.000Z",
            subscriptionId: "cakto-subscription-1",
            checkoutReference: null,
            customerName: null,
            customerEmail: null,
            offerId: null,
          };
        },
      }),
    );

    await deliverCaktoWebhook(service, {
      event: "refund",
      secret: "webhook-secret",
      data: {
        id: "order-without-time",
        subscription: "cakto-subscription-1",
      },
    });

    assert.equal(retrievedOrderId, "order-without-time");
    assert.equal(mutation?.status, SubscriptionStatus.REFUNDED);
    assert.equal(
      (mutation?.canceledAt as Date).toISOString(),
      "2026-07-16T12:00:00.000Z",
    );
  });

  it("envia terminal sem timestamp confirmado para revisão manual", async () => {
    process.env.CAKTO_WEBHOOK_SECRET = "webhook-secret";
    let mutated = false;
    let rescheduled: Record<string, unknown> | undefined;
    const repository = {
      applyWebhookMutation: async () => {
        mutated = true;
      },
      rescheduleWebhookEvent: async (input: Record<string, unknown>) => {
        rescheduled = input;
      },
    } as unknown as IBillingRepository;
    const service = createBillingService(
      repository,
      gateway({
        retrieveOrder: async (orderId: string) => ({
          id: orderId,
          status: "refunded",
          amount: null,
          paymentMethod: null,
          paidAt: null,
          refundedAt: null,
          chargedbackAt: null,
          canceledAt: null,
          updatedAt: null,
          subscriptionId: "cakto-subscription-1",
          checkoutReference: null,
          customerName: null,
          customerEmail: null,
          offerId: null,
        }),
      }),
    );

    await service.processCaktoWebhook({
      event: "refund",
      secret: "webhook-secret",
      data: {
        id: "order-without-any-provider-time",
        subscription: "cakto-subscription-1",
      },
    });
    const batch = await service.processPendingCaktoWebhooks();

    assert.equal(batch.manualReview, 1);
    assert.equal(mutated, false);
    assert.equal(rescheduled?.manualReview, true);
  });

  it("ignora cancelamento de assinatura anterior ao último pagamento", async () => {
    process.env.CAKTO_WEBHOOK_SECRET = "webhook-secret";
    const accessEndsAt = new Date("2026-08-18T12:00:00.000Z");
    let mutation: Record<string, unknown> | undefined;
    const repository = {
      findForWebhook: async () =>
        subscription({
          status: SubscriptionStatus.ACTIVE,
          accessEndsAt,
          caktoSubscriptionId: "cakto-subscription-1",
          caktoLastOrderId: "new-order",
          lastPaymentAt: new Date("2026-07-18T12:00:00.000Z"),
        }),
      applyWebhookMutation: async (_id: string, input: Record<string, unknown>) => {
        mutation = input;
      },
    } as unknown as IBillingRepository;
    const service = createBillingService(repository);

    await deliverCaktoWebhook(service, {
      event: "subscription_canceled",
      secret: "webhook-secret",
      data: {
        id: "cakto-subscription-1",
        canceledAt: "2026-07-17T12:00:00.000Z",
      },
    });

    assert.deepEqual(mutation, {
      status: SubscriptionStatus.ACTIVE,
      accessEndsAt,
      canceledAt: null,
    });
  });

  it("não corta um trial vigente quando uma tentativa antecipada é recusada", async () => {
    mock.timers.enable({ apis: ["Date"], now: NOW });
    process.env.CAKTO_WEBHOOK_SECRET = "webhook-secret";
    let mutation: Record<string, unknown> | undefined;
    const repository = {
      beginWebhookEvent: async () => true,
      findForWebhook: async () => subscription(),
      applyWebhookMutation: async (_id: string, input: Record<string, unknown>) => {
        mutation = input;
      },
      finishWebhookEvent: async () => undefined,
    } as unknown as IBillingRepository;
    const service = createBillingService(repository, gateway(), operationLock());

    await deliverCaktoWebhook(service, {
      event: "purchase_refused",
      secret: "webhook-secret",
      data: {
        id: "order-refused",
        sck: "orb_checkout-1",
        customer: { email: "seller@orbmetrics.example" },
      },
    });

    assert.equal(mutation?.status, SubscriptionStatus.TRIALING);
    assert.equal(mutation?.accessEndsAt, undefined);
  });

  it("mantém o acesso até o fim do ciclo quando a renovação é cancelada", async () => {
    mock.timers.enable({ apis: ["Date"], now: NOW });
    const accessEndsAt = new Date("2026-08-10T15:00:00.000Z");
    let mutation: Record<string, unknown> | undefined;
    const repository = {
      findForCheckout: async () =>
        subscription({
          status: SubscriptionStatus.ACTIVE,
          accessEndsAt,
          caktoSubscriptionId: "cakto-subscription-1",
        }),
      applyWebhookMutation: async (_id: string, input: Record<string, unknown>) => {
        mutation = input;
      },
    } as unknown as IBillingRepository;
    let canceled = false;
    const service = createBillingService(
      repository,
      gateway({
        cancelSubscription: async () => {
          canceled = true;
        },
      }),
      operationLock(),
    );

    const result = await service.cancelSubscription("user-1");

    assert.equal(canceled, true);
    assert.equal(mutation?.status, SubscriptionStatus.CANCELED);
    assert.equal((mutation?.accessEndsAt as Date).toISOString(), accessEndsAt.toISOString());
    assert.equal(result.accessEndsAt.toISOString(), accessEndsAt.toISOString());
  });

  it("continua permitindo acesso cancelado enquanto o ciclo pago estiver vigente", async () => {
    mock.timers.enable({ apis: ["Date"], now: NOW });
    process.env.BILLING_ACTIVATE_PAID_MODE = "false";
    const repository = {
      getBillingConfiguration: async () => ({
        id: "orbmetrics",
        paidModeActivatedAt: new Date("2026-07-01T12:00:00.000Z"),
        createdAt: NOW,
        updatedAt: NOW,
      }),
      findSubscriptionByUserId: async () =>
        subscription({
          status: SubscriptionStatus.CANCELED,
          accessEndsAt: new Date("2026-08-10T15:00:00.000Z"),
        }),
    } as unknown as IBillingRepository;
    const service = createBillingService(repository, gateway(), operationLock());
    await service.onModuleInit();

    const access = await service.getAccess("user-1");

    assert.equal(access.allowed, true);
    assert.equal(access.status, SubscriptionStatus.CANCELED);
  });

  it("não concede acesso pago ilimitado sem uma vigência confirmada", async () => {
    mock.timers.enable({ apis: ["Date"], now: NOW });
    process.env.BILLING_ACTIVATE_PAID_MODE = "false";
    const repository = {
      getBillingConfiguration: async () => ({
        id: "orbmetrics",
        paidModeActivatedAt: new Date("2026-07-01T12:00:00.000Z"),
        createdAt: NOW,
        updatedAt: NOW,
      }),
      findSubscriptionByUserId: async () =>
        subscription({ status: SubscriptionStatus.ACTIVE, accessEndsAt: null }),
    } as unknown as IBillingRepository;
    const service = createBillingService(repository, gateway(), operationLock());
    await service.onModuleInit();

    const access = await service.getAccess("user-1");

    assert.equal(access.allowed, false);
    assert.equal(access.status, SubscriptionStatus.PAST_DUE);
  });

  it("troca a oferta da assinatura ativa sem criar outro checkout", async () => {
    process.env.CAKTO_OFFER_SCALE_ANNUAL_ID = "offer-scale-annual";
    let changedOffer: string | undefined;
    let mutation: Record<string, unknown> | undefined;
    const repository = {
      findForCheckout: async () =>
        subscription({
          status: SubscriptionStatus.ACTIVE,
          caktoSubscriptionId: "cakto-subscription-1",
        }),
      applyWebhookMutation: async (_id: string, input: Record<string, unknown>) => {
        mutation = input;
      },
    } as unknown as IBillingRepository;
    const service = createBillingService(
      repository,
      gateway({
        changePlan: async (_subscriptionId: string, offerId: string) => {
          changedOffer = offerId;
        },
      }),
      operationLock(),
    );

    const result = await service.changePlan({
      userId: "user-1",
      plan: BillingPlan.SCALE,
      billingInterval: BillingInterval.ANNUAL,
    });

    assert.equal(changedOffer, "offer-scale-annual");
    assert.equal(mutation?.plan, BillingPlan.SCALE);
    assert.equal(mutation?.billingInterval, BillingInterval.ANNUAL);
    assert.deepEqual(result, {
      plan: BillingPlan.SCALE,
      billingInterval: BillingInterval.ANNUAL,
    });
  });

  it("retoma uma alteração aplicada na Cakto quando a finalização local falha", async () => {
    process.env.CAKTO_OFFER_SCALE_ID = "offer-scale";
    const pending = subscription({
      status: SubscriptionStatus.ACTIVE,
      caktoSubscriptionId: "cakto-subscription-1",
      pendingProviderOperation: "change_plan",
      pendingProviderPayload: {
        providerSubscriptionId: "cakto-subscription-1",
        offerId: "offer-scale",
        plan: BillingPlan.SCALE,
        billingInterval: BillingInterval.MONTHLY,
      },
      providerSyncAttemptCount: 1,
      providerSyncStartedAt: NOW,
      providerSyncNextAttemptAt: NOW,
    });
    let providerCalls = 0;
    let completionAttempts = 0;
    const reschedules: Record<string, unknown>[] = [];
    const repository = {
      findForCheckout: async () =>
        subscription({
          status: SubscriptionStatus.ACTIVE,
          caktoSubscriptionId: "cakto-subscription-1",
        }),
      scheduleProviderOperation: async () => true,
      claimProviderOperation: async () => pending,
      claimDueProviderOperations: async () => [
        { ...pending, providerSyncAttemptCount: 2 },
      ],
      completeProviderOperation: async () => {
        completionAttempts += 1;
        return completionAttempts > 1;
      },
      rescheduleProviderOperation: async (input: Record<string, unknown>) => {
        reschedules.push(input);
      },
    } as unknown as IBillingRepository;
    const service = createBillingService(
      repository,
      gateway({
        changePlan: async () => {
          providerCalls += 1;
        },
      }),
    );

    await assert.rejects(
      service.changePlan({ userId: "user-1", plan: BillingPlan.SCALE }),
      /aplicada na Cakto, mas não finalizada localmente/,
    );
    assert.equal(reschedules.length, 1);
    assert.ok(reschedules[0]?.nextAttemptAt instanceof Date);

    const result = await service.processPendingProviderOperations();

    assert.equal(result.completed, 1);
    assert.equal(providerCalls, 2);
    assert.equal(completionAttempts, 2);
  });

  it("não restaura acesso futuro ao retomar cancelamento após reembolso", async () => {
    let completedMutation: Record<string, unknown> | undefined;
    const pending = subscription({
      status: SubscriptionStatus.REFUNDED,
      accessEndsAt: NOW,
      canceledAt: NOW,
      caktoSubscriptionId: "cakto-subscription-1",
      pendingProviderOperation: "cancel_subscription",
      pendingProviderPayload: {
        providerSubscriptionId: "cakto-subscription-1",
        accessEndsAt: "2026-08-17T15:00:00.000Z",
        canceledAt: "2026-07-17T14:00:00.000Z",
      },
      providerSyncAttemptCount: 2,
      providerSyncStartedAt: NOW,
      providerSyncNextAttemptAt: NOW,
    });
    const repository = {
      claimDueProviderOperations: async () => [pending],
      completeProviderOperation: async (input: {
        mutation: Record<string, unknown>;
      }) => {
        completedMutation = input.mutation;
        return true;
      },
    } as unknown as IBillingRepository;
    const service = createBillingService(
      repository,
      gateway({ cancelSubscription: async () => undefined }),
    );

    const result = await service.processPendingProviderOperations();

    assert.equal(result.completed, 1);
    assert.deepEqual(completedMutation, {
      status: SubscriptionStatus.REFUNDED,
      accessEndsAt: NOW,
      canceledAt: NOW,
    });
  });

  it("prepara o checkout anual correto sem reutilizar uma referência mensal", async () => {
    process.env.CAKTO_CHECKOUT_PRO_ANNUAL_URL =
      "https://pay.cakto.com.br/5abwr24";
    process.env.BILLING_ACTIVATE_PAID_MODE = "false";
    let preparedInput: Record<string, unknown> | undefined;
    const annualUser = {
      id: "user-1",
      name: "Seller",
      email: "seller@orbmetrics.example",
      phoneNumber: null,
    };
    const annualSubscription = subscription({
      billingInterval: BillingInterval.ANNUAL,
      checkoutReference: "orb_annual",
      user: annualUser,
      affiliateCode: null,
    });
    const repository = {
      getBillingConfiguration: async () => ({
        id: "orbmetrics",
        paidModeActivatedAt: new Date("2026-07-01T12:00:00.000Z"),
        createdAt: NOW,
        updatedAt: NOW,
      }),
      findForCheckout: async () =>
        subscription({
          billingInterval: BillingInterval.MONTHLY,
          checkoutReference: "orb_monthly",
          user: annualUser,
          affiliateCode: null,
        }),
      prepareCheckout: async (input: Record<string, unknown>) => {
        preparedInput = input;
        return annualSubscription;
      },
    } as unknown as IBillingRepository;
    const service = createBillingService(repository, gateway(), operationLock());
    await service.onModuleInit();

    const result = await service.createCheckout({
      userId: "user-1",
      plan: BillingPlan.PRO,
      billingInterval: BillingInterval.ANNUAL,
    });

    assert.equal(preparedInput?.billingInterval, BillingInterval.ANNUAL);
    assert.notEqual(preparedInput?.checkoutReference, "orb_monthly");
    assert.match(result.checkoutUrl, /^https:\/\/pay\.cakto\.com\.br\/5abwr24\?/);
    assert.match(result.checkoutUrl, /utm_campaign=subscription_pro_annual/);
  });

  it("bloqueia um novo checkout enquanto a Cakto ainda recupera a recorrência", async () => {
    const repository = {
      findForCheckout: async () =>
        subscription({
          status: SubscriptionStatus.PAST_DUE,
          caktoSubscriptionId: "cakto-subscription-1",
        }),
    } as unknown as IBillingRepository;
    const service = createBillingService(repository, gateway(), operationLock());

    await assert.rejects(
      service.createCheckout({ userId: "user-1", plan: BillingPlan.PRO }),
      /recuperação na Cakto/,
    );
  });

  it("libera um novo checkout depois que a assinatura anterior foi cancelada", async () => {
    const previousCheckout = process.env.CAKTO_CHECKOUT_PRO_URL;
    process.env.CAKTO_CHECKOUT_PRO_URL = "https://pay.cakto.com.br/orb-pro";
    const repository = {
      getBillingConfiguration: async () => ({
        id: "orbmetrics",
        paidModeActivatedAt: new Date("2026-07-01T12:00:00.000Z"),
        createdAt: NOW,
        updatedAt: NOW,
      }),
      findForCheckout: async () =>
        subscription({
          status: SubscriptionStatus.CANCELED,
          caktoSubscriptionId: "cakto-subscription-canceled",
          canceledAt: NOW,
          user: {
            id: "user-1",
            name: "Seller",
            email: "seller@orbmetrics.example",
            phoneNumber: null,
          },
          affiliateCode: null,
        }),
    } as unknown as IBillingRepository;
    try {
      const service = createBillingService(repository, gateway(), operationLock());
      const result = await service.createCheckout({
        userId: "user-1",
        plan: BillingPlan.PRO,
      });

      assert.match(result.checkoutUrl, /^https:\/\/pay\.cakto\.com\.br\/orb-pro\?/);
      assert.match(result.checkoutUrl, /sck=orb_checkout-1/);
    } finally {
      if (previousCheckout === undefined) delete process.env.CAKTO_CHECKOUT_PRO_URL;
      else process.env.CAKTO_CHECKOUT_PRO_URL = previousCheckout;
    }
  });

  it("reutiliza o checkout preparado em requisições repetidas", async () => {
    process.env.CAKTO_CHECKOUT_PRO_URL = "https://pay.cakto.com.br/orb-pro";
    process.env.BILLING_ACTIVATE_PAID_MODE = "false";
    let prepared = 0;
    const repository = {
      getBillingConfiguration: async () => ({
        id: "orbmetrics",
        paidModeActivatedAt: new Date("2026-07-01T12:00:00.000Z"),
        createdAt: NOW,
        updatedAt: NOW,
      }),
      findForCheckout: async () =>
        subscription({
          checkoutReference: "orb_existing",
          user: {
            id: "user-1",
            name: "Seller",
            email: "seller@orbmetrics.example",
            phoneNumber: null,
          },
          affiliateCode: null,
        }),
      prepareCheckout: async () => {
        prepared += 1;
        throw new Error("não deveria preparar outro checkout");
      },
    } as unknown as IBillingRepository;
    const service = createBillingService(repository, gateway(), operationLock());
    await service.onModuleInit();

    const first = await service.createCheckout({ userId: "user-1" });
    const second = await service.createCheckout({ userId: "user-1" });

    assert.equal(first.checkoutUrl, second.checkoutUrl);
    assert.match(first.checkoutUrl, /sck=orb_existing/);
    assert.equal(new URL(first.checkoutUrl).searchParams.has("coupon"), false);
    assert.equal(prepared, 0);
  });

  it("não abre checkout enquanto o beta estiver ativo", async () => {
    process.env.CAKTO_CHECKOUT_PRO_URL = "https://pay.cakto.com.br/orb-pro";
    process.env.BILLING_ACTIVATE_PAID_MODE = "false";
    const repository = {
      getBillingConfiguration: async () => ({
        id: "orbmetrics",
        paidModeActivatedAt: null,
        createdAt: NOW,
        updatedAt: NOW,
      }),
      findForCheckout: async () =>
        subscription({
          user: {
            id: "user-1",
            name: "Seller",
            email: "seller@orbmetrics.example",
            phoneNumber: null,
          },
          affiliateCode: null,
        }),
    } as unknown as IBillingRepository;
    const service = createBillingService(repository, gateway(), operationLock());
    await service.onModuleInit();

    await assert.rejects(
      service.createCheckout({ userId: "user-1" }),
      /checkout será liberado quando o período beta/,
    );
  });

  it("serializa mutações concorrentes da mesma assinatura", async () => {
    let lockOwner: string | null = null;
    const cache = {
      setIfAbsentRaw: async (_key: string, owner: string) => {
        if (lockOwner) return false;
        lockOwner = owner;
        return true;
      },
      deleteIfMatchesRaw: async (_key: string, owner: string) => {
        if (lockOwner !== owner) return false;
        lockOwner = null;
        return true;
      },
    } as unknown as CacheService;
    const lock = new BillingOperationLockService(cache);
    let finishFirst: (() => void) | undefined;
    let markStarted: (() => void) | undefined;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    const first = lock.runExclusive(
      "user-1",
      () =>
        new Promise<void>((resolve) => {
          finishFirst = resolve;
          markStarted?.();
        }),
    );
    await started;

    await assert.rejects(
      lock.runExclusive("user-1", async () => undefined),
      /alteração de assinatura em andamento/,
    );
    finishFirst?.();
    await first;
    assert.equal(lockOwner, null);
  });

  it("trata cancelamento já aplicado na Cakto como sucesso idempotente", async () => {
    process.env.CAKTO_CLIENT_ID = "client-id";
    process.env.CAKTO_CLIENT_SECRET = "client-secret";
    let requestCount = 0;
    mock.method(globalThis, "fetch", async () => {
      requestCount += 1;
      if (requestCount === 1) {
        return new Response(
          JSON.stringify({ access_token: "token", expires_in: 3600 }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ detail: "Assinatura já cancelada." }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    });
    const cakto = new CaktoBillingGateway();

    await cakto.cancelSubscription("cakto-subscription-1");

    assert.equal(requestCount, 2);
  });

  it("preserva timestamps causais ao consultar um pedido na Cakto", async () => {
    process.env.CAKTO_CLIENT_ID = "client-id";
    process.env.CAKTO_CLIENT_SECRET = "client-secret";
    mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith("/public_api/token/")) {
        return new Response(
          JSON.stringify({ access_token: "token", expires_in: 3600 }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          id: "order-1",
          status: "chargedback",
          paidAt: "2026-07-15T12:00:00.000Z",
          refundedAt: "2026-07-16T12:00:00.000Z",
          chargedbackAt: "2026-07-17T12:00:00.000Z",
          canceledAt: "2026-07-17T11:00:00.000Z",
          updatedAt: "2026-07-17T12:00:01.000Z",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });
    const cakto = new CaktoBillingGateway();

    const order = await cakto.retrieveOrder("order-1");

    assert.equal(order.refundedAt, "2026-07-16T12:00:00.000Z");
    assert.equal(order.chargedbackAt, "2026-07-17T12:00:00.000Z");
    assert.equal(order.canceledAt, "2026-07-17T11:00:00.000Z");
    assert.equal(order.updatedAt, "2026-07-17T12:00:01.000Z");
  });

  it("solicita o estorno no endpoint oficial de refundOrder", async () => {
    process.env.CAKTO_CLIENT_ID = "client-id";
    process.env.CAKTO_CLIENT_SECRET = "client-secret";
    const requests: Array<{ url: string; method: string | undefined }> = [];
    mock.method(
      globalThis,
      "fetch",
      async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      requests.push({ url, method: init?.method });
      if (url.endsWith("/public_api/token/")) {
        return new Response(
          JSON.stringify({ access_token: "token", expires_in: 3600 }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ detail: "Reembolso solicitado." }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
      },
    );
    const cakto = new CaktoBillingGateway();

    await cakto.refundOrder("order/with unsafe chars");

    assert.equal(requests.length, 2);
    assert.equal(requests[1]?.method, "POST");
    assert.match(
      requests[1]?.url ?? "",
      /\/public_api\/orders\/order%2Fwith%20unsafe%20chars\/refund\/$/,
    );
  });
});
