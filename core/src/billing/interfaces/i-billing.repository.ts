import type { MetaPurchase } from "../../meta-conversions/meta-conversions.types";
import type {
  AffiliateCode,
  BillingManualAccess,
  BillingConfiguration,
  BillingInterval,
  BillingPlan,
  CaktoOrphanPayment,
  CaktoOrphanPaymentStatus,
  CaktoWebhookEvent,
  Prisma,
  SubscriptionStatus,
  UserSubscription,
} from "@prisma/client";
import type { AdminBillingFilters, AdminCaktoWebhookQuery, CaktoSubscriptionMutation } from "../billing.types";
import type * as ManualBillingTypes from "../billing.types";

export type SubscriptionCheckoutRecord = UserSubscription & {
  user: { id: string; name: string; email: string; phoneNumber: string | null };
  affiliateCode: AffiliateCode | null;
  manualAccess: BillingManualAccess | null;
};

export type WebhookSubscriptionCandidates = {
  byCheckoutReference: UserSubscription | null;
  byCaktoSubscriptionId: UserSubscription | null;
  byCustomerEmail: UserSubscription[];
};

export type AffiliateCodeWithCount = AffiliateCode & {
  _count: { subscriptions: number };
};

export type PaidModeActivationResult = {
  configuration: BillingConfiguration;
  activatedNow: boolean;
  trialSubscriptionsUpdated: number;
};

export type PlansV2ActivationResult = {
  configuration: BillingConfiguration;
  activatedNow: boolean;
};

export type SubscriptionExpirationResult = {
  expiredSubscriptions: number;
  pastDueSubscriptions: number;
};

export type CreateCaktoOrphanPaymentInput = {
  orderId: string;
  webhookEventKey: string;
  eventType: string;
  caktoSubscriptionId?: string | null;
  checkoutReference?: string | null;
  customerName?: string | null;
  customerEmail?: string | null;
  offerId?: string | null;
  amount?: string | null;
  paymentMethod?: string | null;
  paidAt?: Date | null;
  refundEligibleAt: Date;
};

export type AdminBillingSubscriptionRecord = Prisma.UserSubscriptionGetPayload<{
  include: {
    user: { select: { id: true; name: true; email: true; createdAt: true } };
    affiliateCode: { select: { code: true } };
    manualAccess: true;
  };
}>;

export type AdminBillingRepositoryResult = {
  subscriptions: AdminBillingSubscriptionRecord[];
  total: number;
  entitledCount: number;
  paidCount: number;
  statusCounts: Array<{ status: SubscriptionStatus; count: number }>;
  orphanPayments: CaktoOrphanPayment[];
  orphanStatusCounts: Array<{ status: CaktoOrphanPaymentStatus; count: number }>;
};

export type AdminCaktoWebhookRecord = Pick<CaktoWebhookEvent,
  "id" | "eventType" | "orderId" | "subscriptionId" | "processingStatus" |
  "processingAttemptCount" | "nextProcessingAttemptAt" | "processingError" |
  "processingStartedAt" | "processedAt" | "createdAt" | "updatedAt"
>;

export interface IBillingRepository {
  getBillingConfiguration(): Promise<BillingConfiguration | null>;
  activatePlansV2(input: { activatedAt: Date }): Promise<PlansV2ActivationResult>;
  activatePaidMode(input: {
    activatedAt: Date;
    trialEndsAt: Date;
    eligibleStatuses: SubscriptionStatus[];
  }): Promise<PaidModeActivationResult>;
  findSubscriptionByUserId(userId: string): Promise<UserSubscription | null>;
  findManualAccessTarget(userId: string): Promise<ManualBillingTypes.ManualAccessTargetRecord | null>;
  createManualAccess(input: ManualBillingTypes.CreateManualAccessRecordInput): Promise<BillingManualAccess>;
  updateManualAccess(input: ManualBillingTypes.UpdateManualAccessRecordInput): Promise<BillingManualAccess>;
  revokeManualAccess(input: ManualBillingTypes.RevokeManualAccessRecordInput): Promise<BillingManualAccess | null>;
  expireSubscriptions(input: {
    now: Date;
    userId?: string;
  }): Promise<SubscriptionExpirationResult>;
  findAffiliateByCode(code: string): Promise<AffiliateCode | null>;
  findUserCreatedAt(userId: string): Promise<Date | null>;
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
  }): Promise<UserSubscription>;
  findForCheckout(userId: string): Promise<SubscriptionCheckoutRecord | null>;
  prepareCheckout(input: {
    userId: string;
    plan: BillingPlan;
    billingInterval: BillingInterval;
    checkoutReference: string;
  }): Promise<SubscriptionCheckoutRecord>;
  findWebhookSubscriptionCandidates(input: {
    checkoutReference?: string | null;
    caktoSubscriptionId?: string | null;
    customerEmail?: string | null;
  }): Promise<WebhookSubscriptionCandidates>;
  beginWebhookEvent(input: {
    externalEventKey: string;
    eventType: string;
    orderId?: string | null;
    subscriptionId?: string | null;
    payload: Prisma.InputJsonValue;
  }): Promise<boolean>;
  claimPendingWebhookEvents(input: {
    now: Date;
    staleBefore: Date;
    limit: number;
  }): Promise<CaktoWebhookEvent[]>;
  applyWebhookMutation(
    subscriptionId: string,
    mutation: CaktoSubscriptionMutation,
    purchase?: MetaPurchase,
  ): Promise<void>;
  finishWebhookEvent(id: string): Promise<void>;
  rescheduleWebhookEvent(input: {
    id: string;
    nextAttemptAt: Date;
    error: string;
    manualReview: boolean;
  }): Promise<void>;
  scheduleProviderOperation(input: {
    subscriptionId: string;
    operation: string;
    payload: Prisma.InputJsonValue;
    requestedAt: Date;
  }): Promise<boolean>;
  claimProviderOperation(input: {
    subscriptionId: string;
    now: Date;
    staleBefore: Date;
  }): Promise<UserSubscription | null>;
  claimDueProviderOperations(input: {
    now: Date;
    staleBefore: Date;
    limit: number;
  }): Promise<UserSubscription[]>;
  completeProviderOperation(input: {
    subscriptionId: string;
    operation: string;
    mutation: CaktoSubscriptionMutation;
  }): Promise<boolean>;
  rescheduleProviderOperation(input: {
    subscriptionId: string;
    operation: string;
    nextAttemptAt: Date | null;
    error: string;
  }): Promise<void>;
  upsertOrphanPayment(
    input: CreateCaktoOrphanPaymentInput,
  ): Promise<CaktoOrphanPayment>;
  markOrphanFromTerminalWebhook(input: {
    orderId?: string | null;
    caktoSubscriptionId?: string | null;
    status: CaktoOrphanPaymentStatus;
    occurredAt: Date;
  }): Promise<number>;
  claimDueOrphanPayments(input: {
    now: Date;
    staleBefore: Date;
    limit: number;
  }): Promise<CaktoOrphanPayment[]>;
  findWebhookPayload(
    externalEventKey: string,
  ): Promise<Prisma.JsonValue | null>;
  updateOrphanProviderDetails(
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
  ): Promise<void>;
  markOrphanRecurrenceCanceled(id: string, canceledAt: Date): Promise<void>;
  markOrphanRefundRequested(id: string, requestedAt: Date): Promise<void>;
  markOrphanRefunded(id: string, refundedAt: Date): Promise<void>;
  resolveOrphanPayment(input: {
    orphanId: string;
    subscriptionId: string;
    mutation: CaktoSubscriptionMutation;
    resolvedAt: Date;
  }): Promise<boolean>;
  rescheduleOrphanPayment(input: {
    id: string;
    nextAttemptAt: Date;
    error: string;
    manualReview: boolean;
  }): Promise<void>;
  getAdminBilling(
    input: AdminBillingFilters,
    now: Date,
    paidMode: boolean,
    freePlanAvailable: boolean,
  ): Promise<AdminBillingRepositoryResult>;
  listAdminCaktoWebhooks(input: AdminCaktoWebhookQuery & {
    from: Date;
    staleBefore: Date;
    pageSize: number;
  }): Promise<AdminCaktoWebhookRecord[]>;
  listAffiliateCodes(): Promise<AffiliateCodeWithCount[]>;
  createAffiliateCode(input: {
    code: string;
    affiliateEmail: string;
    caktoAffiliateCode: string;
    active: boolean;
  }): Promise<AffiliateCodeWithCount>;
  updateAffiliateCode(
    id: string,
    input: Partial<{
      code: string;
      affiliateEmail: string;
      caktoAffiliateCode: string;
      active: boolean;
    }>,
  ): Promise<AffiliateCodeWithCount>;
}
