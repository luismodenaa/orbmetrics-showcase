import type { MetaPurchase } from "../meta-conversions/meta-conversions.types";
import { persistMetaPurchase } from "../meta-conversions/meta-conversions.repository";
import { Injectable } from "@nestjs/common";
import {
  CaktoOrphanPaymentStatus,
  Prisma,
  SubscriptionStatus,
  type BillingInterval,
  type BillingPlan,
} from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import type {
  AffiliateCodeWithCount,
  AdminBillingRepositoryResult,
  AdminCaktoWebhookRecord,
  CreateCaktoOrphanPaymentInput,
  IBillingRepository,
  PaidModeActivationResult,
  PlansV2ActivationResult,
  SubscriptionExpirationResult,
  SubscriptionCheckoutRecord,
} from "./interfaces/i-billing.repository";
import type { AdminBillingFilters, AdminCaktoWebhookQuery, CaktoSubscriptionMutation } from "./billing.types";
import { billingEntitlementFilters } from "./billing-entitlement-filter";

const BILLING_TRANSACTION_OPTIONS = {
  maxWait: 10_000,
  timeout: 30_000,
} as const;

@Injectable()
export class BillingRepository implements IBillingRepository {
  constructor(private readonly prisma: PrismaService) {}

  getBillingConfiguration() {
    return this.prisma.billingConfiguration.findUnique({
      where: { id: "orbmetrics" },
    });
  }

  /**
   * Ativa os termos v2 uma única vez e de forma durável. Idempotente e one-way: chamadas repetidas ou
   * concorrentes entre instâncias nunca mudam a data já gravada nem tocam assinaturas existentes.
   */
  activatePlansV2(input: { activatedAt: Date }): Promise<PlansV2ActivationResult> {
    return this.prisma.$transaction(async (transaction) => {
      await transaction.billingConfiguration.upsert({
        where: { id: "orbmetrics" },
        create: { id: "orbmetrics" },
        update: {},
      });
      const activation = await transaction.billingConfiguration.updateMany({
        where: { id: "orbmetrics", plansV2ActivatedAt: null },
        data: { plansV2ActivatedAt: input.activatedAt },
      });
      const configuration = await transaction.billingConfiguration.findUniqueOrThrow({
        where: { id: "orbmetrics" },
      });
      return { configuration, activatedNow: activation.count > 0 };
    }, BILLING_TRANSACTION_OPTIONS);
  }

  activatePaidMode(input: {
    activatedAt: Date;
    trialEndsAt: Date;
    eligibleStatuses: SubscriptionStatus[];
  }): Promise<PaidModeActivationResult> {
    return this.prisma.$transaction(async (transaction) => {
      await transaction.billingConfiguration.upsert({
        where: { id: "orbmetrics" },
        create: { id: "orbmetrics" },
        update: { updatedAt: input.activatedAt },
      });

      const activation = await transaction.billingConfiguration.updateMany({
        where: { id: "orbmetrics", paidModeActivatedAt: null },
        data: { paidModeActivatedAt: input.activatedAt },
      });

      if (activation.count === 0) {
        const configuration = await transaction.billingConfiguration.findUniqueOrThrow({
          where: { id: "orbmetrics" },
        });
        return {
          configuration,
          activatedNow: false,
          trialSubscriptionsUpdated: 0,
        };
      }

      const trials = await transaction.userSubscription.updateMany({
        where: {
          status: { in: input.eligibleStatuses },
          createdAt: { lte: input.activatedAt },
          lastPaymentAt: null,
          caktoSubscriptionId: null,
        },
        data: {
          status: SubscriptionStatus.TRIALING,
          trialStartedAt: input.activatedAt,
          trialEndsAt: input.trialEndsAt,
        },
      });
      const configuration = await transaction.billingConfiguration.findUniqueOrThrow({
        where: { id: "orbmetrics" },
      });

      return {
        configuration,
        activatedNow: true,
        trialSubscriptionsUpdated: trials.count,
      };
    }, BILLING_TRANSACTION_OPTIONS);
  }

  findSubscriptionByUserId(userId: string) {
    return this.prisma.userSubscription.findUnique({
      where: { userId },
      include: { manualAccess: true },
    });
  }

  findManualAccessTarget(userId: string) {
    return this.prisma.userSubscription.findUnique({
      where: { userId },
      include: {
        manualAccess: true,
        user: {
          select: {
            role: true,
            memberOf: {
              select: { id: true, isActive: true, deletedAt: true },
            },
          },
        },
      },
    });
  }

  createManualAccess(input: {
    userId: string;
    plan: BillingPlan;
    grantedAt: Date;
    endsAt: Date | null;
    reason: string;
    grantedByAdminId: string;
  }) {
    return this.prisma.billingManualAccess.upsert({
      where: { userId: input.userId },
      create: input,
      update: {
        plan: input.plan,
        grantedAt: input.grantedAt,
        endsAt: input.endsAt,
        reason: input.reason,
        grantedByAdminId: input.grantedByAdminId,
        revokedAt: null,
        revokedByAdminId: null,
        revokeReason: null,
      },
    });
  }

  updateManualAccess(input: {
    userId: string;
    plan: BillingPlan;
    endsAt: Date | null;
    reason: string;
  }) {
    return this.prisma.billingManualAccess.update({
      where: { userId: input.userId },
      data: {
        plan: input.plan,
        endsAt: input.endsAt,
        reason: input.reason,
      },
    });
  }

  async revokeManualAccess(input: {
    userId: string;
    revokedAt: Date;
    revokedByAdminId: string;
    revokeReason: string;
  }) {
    return this.prisma.$transaction(async (transaction) => {
      const updated = await transaction.billingManualAccess.updateMany({
        where: {
          userId: input.userId,
          revokedAt: null,
          OR: [{ endsAt: null }, { endsAt: { gt: input.revokedAt } }],
        },
        data: {
          revokedAt: input.revokedAt,
          revokedByAdminId: input.revokedByAdminId,
          revokeReason: input.revokeReason,
        },
      });
      if (updated.count === 0) return null;
      return transaction.billingManualAccess.findUniqueOrThrow({
        where: { userId: input.userId },
      });
    }, BILLING_TRANSACTION_OPTIONS);
  }

  expireSubscriptions(input: {
    now: Date;
    userId?: string;
  }): Promise<SubscriptionExpirationResult> {
    const userScope = input.userId ? { userId: input.userId } : {};

    return this.prisma.$transaction(async (transaction) => {
      const expired = await transaction.userSubscription.updateMany({
        where: {
          ...userScope,
          status: SubscriptionStatus.TRIALING,
          trialEndsAt: { lte: input.now },
        },
        data: { status: SubscriptionStatus.EXPIRED },
      });
      const pastDue = await transaction.userSubscription.updateMany({
        where: {
          ...userScope,
          status: SubscriptionStatus.ACTIVE,
          OR: [
            { accessEndsAt: null },
            { accessEndsAt: { lte: input.now } },
          ],
        },
        data: { status: SubscriptionStatus.PAST_DUE },
      });

      return {
        expiredSubscriptions: expired.count,
        pastDueSubscriptions: pastDue.count,
      };
    }, BILLING_TRANSACTION_OPTIONS);
  }

  findAffiliateByCode(code: string) {
    return this.prisma.affiliateCode.findFirst({
      where: { code, active: true },
    });
  }

  async findUserCreatedAt(userId: string): Promise<Date | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { createdAt: true },
    });
    return user ? user.createdAt : null;
  }

  ensureTrial(input: {
    userId: string;
    plan: BillingPlan;
    billingInterval: BillingInterval;
    trialStartedAt: Date;
    trialEndsAt: Date;
    status?: SubscriptionStatus;
    affiliateCodeId?: string | null;
    pricingTermsVersion?: string | null;
    freePlanEligible?: boolean | null;
  }) {
    return this.prisma.userSubscription.upsert({
      where: { userId: input.userId },
      create: input,
      update: {
        plan: input.plan,
        billingInterval: input.billingInterval,
        ...(input.affiliateCodeId ? { affiliateCodeId: input.affiliateCodeId } : {}),
      },
    });
  }

  findForCheckout(userId: string): Promise<SubscriptionCheckoutRecord | null> {
    return this.prisma.userSubscription.findUnique({
      where: { userId },
      include: {
        user: { select: { id: true, name: true, email: true, phoneNumber: true } },
        affiliateCode: true,
        manualAccess: true,
      },
    });
  }

  prepareCheckout(input: {
    userId: string;
    plan: BillingPlan;
    billingInterval: BillingInterval;
    checkoutReference: string;
  }): Promise<SubscriptionCheckoutRecord> {
    return this.prisma.userSubscription.update({
      where: { userId: input.userId },
      data: {
        plan: input.plan,
        billingInterval: input.billingInterval,
        checkoutReference: input.checkoutReference,
      },
      include: {
        user: { select: { id: true, name: true, email: true, phoneNumber: true } },
        affiliateCode: true,
        manualAccess: true,
      },
    });
  }

  async findWebhookSubscriptionCandidates(input: {
    checkoutReference?: string | null;
    caktoSubscriptionId?: string | null;
    customerEmail?: string | null;
  }) {
    const [byCheckoutReference, byCaktoSubscriptionId, byCustomerEmail] =
      await Promise.all([
        input.checkoutReference
          ? this.prisma.userSubscription.findUnique({
              where: { checkoutReference: input.checkoutReference },
            })
          : Promise.resolve(null),
        input.caktoSubscriptionId
          ? this.prisma.userSubscription.findUnique({
              where: { caktoSubscriptionId: input.caktoSubscriptionId },
            })
          : Promise.resolve(null),
        input.customerEmail
          ? this.prisma.userSubscription.findMany({
              where: {
                user: {
                  email: { equals: input.customerEmail, mode: "insensitive" },
                },
              },
              orderBy: { id: "asc" },
              take: 2,
            })
          : Promise.resolve([]),
      ]);

    return {
      byCheckoutReference,
      byCaktoSubscriptionId,
      byCustomerEmail,
    };
  }

  async beginWebhookEvent(input: {
    externalEventKey: string;
    eventType: string;
    orderId?: string | null;
    subscriptionId?: string | null;
    payload: Prisma.InputJsonValue;
  }): Promise<boolean> {
    try {
      await this.prisma.caktoWebhookEvent.create({ data: input });
      return true;
    } catch (error: unknown) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") {
        throw error;
      }
      return false;
    }
  }

  async claimPendingWebhookEvents(input: {
    now: Date;
    staleBefore: Date;
    limit: number;
  }) {
    const claimable: Prisma.CaktoWebhookEventWhereInput = {
      OR: [
        {
          processingStatus: { in: ["received", "failed"] },
          nextProcessingAttemptAt: { lte: input.now },
        },
        {
          processingStatus: "processing",
          OR: [
            { processingStartedAt: { lte: input.staleBefore } },
            { processingStartedAt: null },
          ],
        },
      ],
    };
    const candidates = await this.prisma.caktoWebhookEvent.findMany({
      where: claimable,
      orderBy: [{ nextProcessingAttemptAt: "asc" }, { createdAt: "asc" }],
      take: Math.min(Math.max(input.limit, 1), 50),
    });

    const claimed = [];
    for (const candidate of candidates) {
      const result = await this.prisma.caktoWebhookEvent.updateMany({
        where: { id: candidate.id, ...claimable },
        data: {
          processingStatus: "processing",
          processingStartedAt: input.now,
          processingAttemptCount: { increment: 1 },
          processingError: null,
        },
      });
      if (result.count !== 1) continue;
      claimed.push(
        await this.prisma.caktoWebhookEvent.findUniqueOrThrow({
          where: { id: candidate.id },
        }),
      );
    }
    return claimed;
  }

  async applyWebhookMutation(
    subscriptionId: string,
    mutation: CaktoSubscriptionMutation,
    purchase?: MetaPurchase,
  ): Promise<void> {
    if (!purchase) {
      await this.prisma.userSubscription.update({ where: { id: subscriptionId }, data: mutation });
      return;
    }
    await this.prisma.$transaction(async (tx) => {
      const subscription = await tx.userSubscription.update({ where: { id: subscriptionId }, data: mutation });
      await persistMetaPurchase(tx, subscription.userId, purchase);
    });
  }

  async finishWebhookEvent(id: string): Promise<void> {
    await this.prisma.caktoWebhookEvent.updateMany({
      where: { id, processingStatus: "processing" },
      data: {
        processingStatus: "processed",
        processingStartedAt: null,
        processingError: null,
        processedAt: new Date(),
      },
    });
  }

  async rescheduleWebhookEvent(input: {
    id: string;
    nextAttemptAt: Date;
    error: string;
    manualReview: boolean;
  }): Promise<void> {
    await this.prisma.caktoWebhookEvent.updateMany({
      where: { id: input.id, processingStatus: "processing" },
      data: {
        processingStatus: input.manualReview ? "manual_review" : "failed",
        processingStartedAt: null,
        nextProcessingAttemptAt: input.nextAttemptAt,
        processingError: input.error,
      },
    });
  }

  async scheduleProviderOperation(input: {
    subscriptionId: string;
    operation: string;
    payload: Prisma.InputJsonValue;
    requestedAt: Date;
  }): Promise<boolean> {
    const result = await this.prisma.userSubscription.updateMany({
      where: {
        id: input.subscriptionId,
        pendingProviderOperation: null,
      },
      data: {
        pendingProviderOperation: input.operation,
        pendingProviderPayload: input.payload,
        providerSyncAttemptCount: 0,
        providerSyncStartedAt: null,
        providerSyncNextAttemptAt: input.requestedAt,
        providerSyncError: null,
      },
    });
    return result.count === 1;
  }

  async claimProviderOperation(input: {
    subscriptionId: string;
    now: Date;
    staleBefore: Date;
  }) {
    const candidate = await this.prisma.userSubscription.findFirst({
      where: {
        id: input.subscriptionId,
        pendingProviderOperation: { not: null },
        providerSyncNextAttemptAt: { lte: input.now },
        OR: [
          { providerSyncStartedAt: null },
          { providerSyncStartedAt: { lte: input.staleBefore } },
        ],
      },
    });
    if (!candidate?.pendingProviderOperation) return null;
    return this.claimProviderOperationCandidate(candidate, input);
  }

  async claimDueProviderOperations(input: {
    now: Date;
    staleBefore: Date;
    limit: number;
  }) {
    const candidates = await this.prisma.userSubscription.findMany({
      where: {
        pendingProviderOperation: { not: null },
        providerSyncNextAttemptAt: { lte: input.now },
        OR: [
          { providerSyncStartedAt: null },
          { providerSyncStartedAt: { lte: input.staleBefore } },
        ],
      },
      orderBy: [{ providerSyncNextAttemptAt: "asc" }, { updatedAt: "asc" }],
      take: Math.min(Math.max(input.limit, 1), 25),
    });
    const claimed = [];
    for (const candidate of candidates) {
      if (!candidate.pendingProviderOperation) continue;
      const result = await this.claimProviderOperationCandidate(candidate, input);
      if (result) claimed.push(result);
    }
    return claimed;
  }

  async completeProviderOperation(input: {
    subscriptionId: string;
    operation: string;
    mutation: CaktoSubscriptionMutation;
  }): Promise<boolean> {
    const result = await this.prisma.userSubscription.updateMany({
      where: {
        id: input.subscriptionId,
        pendingProviderOperation: input.operation,
      },
      data: {
        ...input.mutation,
        pendingProviderOperation: null,
        pendingProviderPayload: Prisma.DbNull,
        providerSyncAttemptCount: 0,
        providerSyncStartedAt: null,
        providerSyncNextAttemptAt: null,
        providerSyncError: null,
      },
    });
    return result.count === 1;
  }

  async rescheduleProviderOperation(input: {
    subscriptionId: string;
    operation: string;
    nextAttemptAt: Date | null;
    error: string;
  }): Promise<void> {
    await this.prisma.userSubscription.updateMany({
      where: {
        id: input.subscriptionId,
        pendingProviderOperation: input.operation,
      },
      data: {
        providerSyncStartedAt: null,
        providerSyncNextAttemptAt: input.nextAttemptAt,
        providerSyncError: input.error,
      },
    });
  }

  private async claimProviderOperationCandidate(
    candidate: {
      id: string;
      pendingProviderOperation: string | null;
    },
    input: { now: Date; staleBefore: Date },
  ) {
    if (!candidate.pendingProviderOperation) return null;
    const result = await this.prisma.userSubscription.updateMany({
      where: {
        id: candidate.id,
        pendingProviderOperation: candidate.pendingProviderOperation,
        providerSyncNextAttemptAt: { lte: input.now },
        OR: [
          { providerSyncStartedAt: null },
          { providerSyncStartedAt: { lte: input.staleBefore } },
        ],
      },
      data: {
        providerSyncStartedAt: input.now,
        providerSyncAttemptCount: { increment: 1 },
        providerSyncError: null,
      },
    });
    if (result.count !== 1) return null;
    return this.prisma.userSubscription.findUniqueOrThrow({
      where: { id: candidate.id },
    });
  }

  upsertOrphanPayment(
    input: CreateCaktoOrphanPaymentInput,
  ) {
    return this.prisma.caktoOrphanPayment.upsert({
      where: { orderId: input.orderId },
      create: input,
      update: {
        webhookEventKey: input.webhookEventKey,
        eventType: input.eventType,
        ...(input.caktoSubscriptionId
          ? { caktoSubscriptionId: input.caktoSubscriptionId }
          : {}),
        ...(input.checkoutReference
          ? { checkoutReference: input.checkoutReference }
          : {}),
        ...(input.customerName ? { customerName: input.customerName } : {}),
        ...(input.customerEmail ? { customerEmail: input.customerEmail } : {}),
        ...(input.offerId ? { offerId: input.offerId } : {}),
        ...(input.amount ? { amount: input.amount } : {}),
        ...(input.paymentMethod ? { paymentMethod: input.paymentMethod } : {}),
        ...(input.paidAt ? { paidAt: input.paidAt } : {}),
      },
    });
  }

  async markOrphanFromTerminalWebhook(input: {
    orderId?: string | null;
    caktoSubscriptionId?: string | null;
    status: CaktoOrphanPaymentStatus;
    occurredAt: Date;
  }): Promise<number> {
    const identifiers: Prisma.CaktoOrphanPaymentWhereInput[] = [];
    if (input.orderId) identifiers.push({ orderId: input.orderId });
    if (!input.orderId && input.caktoSubscriptionId) {
      identifiers.push({ caktoSubscriptionId: input.caktoSubscriptionId });
    }
    if (identifiers.length === 0) return 0;
    const orphan = await this.prisma.caktoOrphanPayment.findFirst({
      where: { OR: identifiers },
      orderBy: [{ createdAt: "desc" }],
      select: { id: true },
    });
    if (!orphan) return 0;
    const result = await this.prisma.caktoOrphanPayment.updateMany({
      where: { id: orphan.id },
      data: {
        status: input.status,
        providerOrderStatus:
          input.status === CaktoOrphanPaymentStatus.CHARGEBACK
            ? "chargeback"
            : "refunded",
        refundedAt: input.occurredAt,
        lastError: null,
      },
    });
    return result.count;
  }

  async claimDueOrphanPayments(input: {
    now: Date;
    staleBefore: Date;
    limit: number;
  }) {
    const candidates = await this.prisma.caktoOrphanPayment.findMany({
      where: {
        OR: [
          {
            status: CaktoOrphanPaymentStatus.AWAITING_RECONCILIATION,
            refundEligibleAt: { lte: input.now },
          },
          {
            status: CaktoOrphanPaymentStatus.PROCESSING,
            OR: [
              { lastRefundAttemptAt: { lte: input.staleBefore } },
              { lastRefundAttemptAt: null },
            ],
          },
        ],
      },
      orderBy: [{ refundEligibleAt: "asc" }, { createdAt: "asc" }],
      take: Math.min(Math.max(input.limit, 1), 25),
    });

    const claimed = [];
    for (const candidate of candidates) {
      const where: Prisma.CaktoOrphanPaymentWhereInput =
        candidate.status === CaktoOrphanPaymentStatus.PROCESSING
          ? {
              id: candidate.id,
              status: CaktoOrphanPaymentStatus.PROCESSING,
              OR: [
                { lastRefundAttemptAt: { lte: input.staleBefore } },
                { lastRefundAttemptAt: null },
              ],
            }
          : {
              id: candidate.id,
              status: CaktoOrphanPaymentStatus.AWAITING_RECONCILIATION,
              refundEligibleAt: { lte: input.now },
            };
      const result = await this.prisma.caktoOrphanPayment.updateMany({
        where,
        data: {
          status: CaktoOrphanPaymentStatus.PROCESSING,
          lastRefundAttemptAt: input.now,
          refundAttemptCount: { increment: 1 },
          lastError: null,
        },
      });
      if (result.count === 1) {
        claimed.push({
          ...candidate,
          status: CaktoOrphanPaymentStatus.PROCESSING,
          lastRefundAttemptAt: input.now,
          refundAttemptCount: candidate.refundAttemptCount + 1,
          lastError: null,
        });
      }
    }
    return claimed;
  }

  async findWebhookPayload(externalEventKey: string) {
    const event = await this.prisma.caktoWebhookEvent.findUnique({
      where: { externalEventKey },
      select: { payload: true },
    });
    return event?.payload ?? null;
  }

  async updateOrphanProviderDetails(
    id: string,
    input: Partial<{
      providerOrderStatus: string;
      caktoSubscriptionId: string;
      checkoutReference: string;
      customerName: string;
      customerEmail: string;
      offerId: string;
      amount: string;
      paymentMethod: string;
      paidAt: Date;
    }>,
  ): Promise<void> {
    await this.prisma.caktoOrphanPayment.update({ where: { id }, data: input });
  }

  async markOrphanRecurrenceCanceled(id: string, canceledAt: Date): Promise<void> {
    await this.prisma.caktoOrphanPayment.update({
      where: { id },
      data: { recurrenceCanceledAt: canceledAt, lastError: null },
    });
  }

  async markOrphanRefundRequested(id: string, requestedAt: Date): Promise<void> {
    await this.prisma.caktoOrphanPayment.updateMany({
      where: { id, status: CaktoOrphanPaymentStatus.PROCESSING },
      data: {
        status: CaktoOrphanPaymentStatus.REFUND_REQUESTED,
        providerOrderStatus: "refund_requested",
        refundRequestedAt: requestedAt,
        lastError: null,
      },
    });
  }

  async markOrphanRefunded(id: string, refundedAt: Date): Promise<void> {
    await this.prisma.caktoOrphanPayment.update({
      where: { id },
      data: {
        status: CaktoOrphanPaymentStatus.REFUNDED,
        providerOrderStatus: "refunded",
        refundedAt,
        lastError: null,
      },
    });
  }

  resolveOrphanPayment(input: {
    orphanId: string;
    subscriptionId: string;
    mutation: CaktoSubscriptionMutation;
    resolvedAt: Date;
  }): Promise<boolean> {
    return this.prisma.$transaction(async (transaction) => {
      const claimed = await transaction.caktoOrphanPayment.updateMany({
        where: {
          id: input.orphanId,
          status: CaktoOrphanPaymentStatus.PROCESSING,
        },
        data: {
          status: CaktoOrphanPaymentStatus.RESOLVED,
          resolvedAt: input.resolvedAt,
          lastError: null,
        },
      });
      if (claimed.count === 0) return false;
      await transaction.userSubscription.update({
        where: { id: input.subscriptionId },
        data: input.mutation,
      });
      return true;
    }, BILLING_TRANSACTION_OPTIONS);
  }

  async rescheduleOrphanPayment(input: {
    id: string;
    nextAttemptAt: Date;
    error: string;
    manualReview: boolean;
  }): Promise<void> {
    await this.prisma.caktoOrphanPayment.updateMany({
      where: {
        id: input.id,
        status: CaktoOrphanPaymentStatus.PROCESSING,
      },
      data: {
        status: input.manualReview
          ? CaktoOrphanPaymentStatus.MANUAL_REVIEW
          : CaktoOrphanPaymentStatus.AWAITING_RECONCILIATION,
        refundEligibleAt: input.nextAttemptAt,
        lastError: input.error,
      },
    });
  }

  async getAdminBilling(
    input: AdminBillingFilters,
    now: Date,
    paidMode: boolean,
    freePlanAvailable: boolean,
  ): Promise<AdminBillingRepositoryResult> {
    const { manual, trial, paid } = billingEntitlementFilters(now);
    const activeEntitlements = [manual, trial, paid];
    const where: Prisma.UserSubscriptionWhereInput = {
      ...(input.status ? { status: input.status } : {}),
      ...(input.plan ? { plan: input.plan } : {}),
      ...(input.billingInterval ? { billingInterval: input.billingInterval } : {}),
      ...(input.accessSource === "MANUAL"
        ? manual
        : input.accessSource === "FREE"
          ? freePlanAvailable
            ? { NOT: activeEntitlements }
            : { id: { in: [] } }
        : {}),
      ...(input.search
        ? {
            OR: [
              { user: { name: { contains: input.search, mode: "insensitive" } } },
              { user: { email: { contains: input.search, mode: "insensitive" } } },
              { caktoCustomerEmail: { contains: input.search, mode: "insensitive" } },
              { checkoutReference: { contains: input.search, mode: "insensitive" } },
              { caktoSubscriptionId: { contains: input.search, mode: "insensitive" } },
              { caktoLastOrderId: { contains: input.search, mode: "insensitive" } },
            ],
          }
        : {}),
    };
    const [
      subscriptions,
      total,
      entitledCount,
      paidCount,
      statusGroups,
      orphanPayments,
      orphanStatusGroups,
    ] = await Promise.all([
      this.prisma.userSubscription.findMany({
        where,
        include: {
          user: { select: { id: true, name: true, email: true, createdAt: true } },
          affiliateCode: { select: { code: true } },
          manualAccess: true,
        },
        orderBy: [{ updatedAt: "desc" }, { createdAt: "desc" }, { id: "desc" }],
        skip: (input.page - 1) * input.pageSize,
        take: input.pageSize,
      }),
      this.prisma.userSubscription.count({ where }),
      this.prisma.userSubscription.count({
        where: paidMode && !freePlanAvailable ? { OR: activeEntitlements } : {},
      }),
      this.prisma.userSubscription.count({ where: { lastPaymentAt: { not: null } } }),
      this.prisma.userSubscription.groupBy({
        by: ["status"],
        _count: { _all: true },
      }),
      this.prisma.caktoOrphanPayment.findMany({
        orderBy: [{ createdAt: "desc" }],
        take: 50,
      }),
      this.prisma.caktoOrphanPayment.groupBy({
        by: ["status"],
        _count: { _all: true },
      }),
    ]);
    return {
      subscriptions,
      total,
      entitledCount,
      paidCount,
      statusCounts: statusGroups.map((group) => ({
        status: group.status,
        count: group._count._all,
      })),
      orphanPayments,
      orphanStatusCounts: orphanStatusGroups.map((group) => ({
        status: group.status,
        count: group._count._all,
      })),
    };
  }

  listAdminCaktoWebhooks(input: AdminCaktoWebhookQuery & {
    from: Date;
    staleBefore: Date;
    pageSize: number;
  }): Promise<AdminCaktoWebhookRecord[]> {
    const incidents: Prisma.CaktoWebhookEventWhereInput = {
      OR: [
        { processingStatus: { in: ["failed", "manual_review"] } },
        { processingStatus: "received", nextProcessingAttemptAt: { lte: input.staleBefore } },
        {
          processingStatus: "processing",
          OR: [
            { processingStartedAt: { lte: input.staleBefore } },
            { processingStartedAt: null },
          ],
        },
      ],
    };
    return this.prisma.caktoWebhookEvent.findMany({
      where: {
        createdAt: { gte: input.from },
        AND: [
          ...(input.status === "incidents" ? [incidents] :
            input.status === "all" ? [] : [{ processingStatus: input.status }]),
          ...(input.reference ? [{ OR: [
            { id: input.reference },
            { orderId: input.reference },
            { subscriptionId: input.reference },
          ] }] : []),
        ],
      },
      select: {
        id: true,
        eventType: true,
        orderId: true,
        subscriptionId: true,
        processingStatus: true,
        processingAttemptCount: true,
        processingStartedAt: true,
        nextProcessingAttemptAt: true,
        processingError: true,
        processedAt: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (input.page - 1) * input.pageSize,
      take: input.pageSize + 1,
    });
  }

  listAffiliateCodes(): Promise<AffiliateCodeWithCount[]> {
    return this.prisma.affiliateCode.findMany({
      include: { _count: { select: { subscriptions: true } } },
      orderBy: [{ createdAt: "desc" }],
    });
  }

  createAffiliateCode(input: {
    code: string;
    affiliateEmail: string;
    caktoAffiliateCode: string;
    active: boolean;
  }): Promise<AffiliateCodeWithCount> {
    return this.prisma.affiliateCode.create({
      data: input,
      include: { _count: { select: { subscriptions: true } } },
    });
  }

  updateAffiliateCode(
    id: string,
    input: Partial<{
      code: string;
      affiliateEmail: string;
      caktoAffiliateCode: string;
      active: boolean;
    }>,
  ): Promise<AffiliateCodeWithCount> {
    return this.prisma.affiliateCode.update({
      where: { id },
      data: input,
      include: { _count: { select: { subscriptions: true } } },
    });
  }
}
