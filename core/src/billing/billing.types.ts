import type {
  BillingManualAccess,
  BillingInterval,
  BillingPlan,
  CaktoOrphanPaymentStatus,
  SubscriptionStatus,
  UserSubscription,
} from "@prisma/client";
import type { BillingAccessPlan, BillingFeature } from "./billing-features";
import type { BillingOrderQuota } from "./billing-order-quota";
import type { BillingTermsVersion } from "./billing-terms";
import type {
  CaktoBillingCycle,
  CaktoSubscriptionDetails,
} from "./interfaces/i-cakto-billing.gateway";

export const BILLING_TRIAL_DAYS = 15;
export const BILLING_MONTHLY_RENEWAL_DAYS = 30;
export const CAKTO_ORPHAN_REFUND_GRACE_MINUTES = 30;
export const CAKTO_ORPHAN_REFUND_MAX_ATTEMPTS = 8;
export const CAKTO_WEBHOOK_MAX_ATTEMPTS = 8;
export const CAKTO_PROVIDER_SYNC_MAX_ATTEMPTS = 8;

export type BillingMode = "BETA" | "PAID";
export type BillingEntitlementSource = "TRIAL" | "CAKTO" | "MANUAL" | "FREE" | null;
export type BillingManualAccessMode = "FIXED" | "PERMANENT";

export type BillingManualAccessSummary = {
  plan: BillingPlan;
  grantedAt: Date;
  endsAt: Date | null;
  permanent: boolean;
};

export type AdminBillingManualAccess = BillingManualAccessSummary & {
  reason: string;
  active: boolean;
  revokedAt: Date | null;
  revokeReason: string | null;
};

export type BillingManualAccessInput = {
  userId: string;
  adminUserId: string;
  plan: BillingPlan;
  mode: BillingManualAccessMode;
  endsAt?: Date | null;
  reason: string;
};

export type ManualAccessTargetRecord = UserSubscription & {
  manualAccess: BillingManualAccess | null;
  user: {
    role: string;
    memberOf: { id: string; isActive: boolean; deletedAt: Date | null } | null;
  };
};

export type CreateManualAccessRecordInput = {
  userId: string;
  plan: BillingPlan;
  grantedAt: Date;
  endsAt: Date | null;
  reason: string;
  grantedByAdminId: string;
};

export type UpdateManualAccessRecordInput = {
  userId: string;
  plan: BillingPlan;
  endsAt: Date | null;
  reason: string;
};

export type RevokeManualAccessRecordInput = {
  userId: string;
  revokedAt: Date;
  revokedByAdminId: string;
  revokeReason: string;
};

export type BillingAccess = {
  allowed: boolean;
  billingMode: BillingMode;
  paidModeActivatedAt: Date | null;
  plan: BillingPlan;
  /** Plano de acesso efetivo. "FREE" é um estado derivado, nunca um plano de assinatura. */
  accessPlan: BillingAccessPlan;
  /** Termos comerciais do contrato: LEGACY (antes dos termos v2) ou V2. */
  termsVersion: BillingTermsVersion;
  /** Recursos efetivos deste acesso, já considerando direitos legados. O guard e a UI devem usar esta lista. */
  accessFeatures: BillingFeature[];
  /** Coleta de pedidos permitida. Independe da cota; é o que mantém contas ativas no marketplace. */
  collectionAllowed: boolean;
  /** Acesso às telas e rotas do produto: direito de acesso e cota de pedidos não excedida. */
  productAccessAllowed: boolean;
  orderQuota: BillingOrderQuota;
  billingInterval: BillingInterval;
  status: SubscriptionStatus;
  trialEndsAt: Date;
  accessEndsAt: Date | null;
  daysRemaining: number;
  entitlementSource: BillingEntitlementSource;
  manualAccess: BillingManualAccessSummary | null;
};

export type BillingOverview = BillingAccess & {
  trialStartedAt: Date;
  affiliateCode: string | null;
  checkoutConfigured: boolean;
  checkoutConfiguredOptions: Array<{
    plan: BillingPlan;
    billingInterval: BillingInterval;
  }>;
};

export type BillingManagementOverview = BillingOverview & {
  paymentMethod: string | null;
  lastPaymentAt: Date | null;
  canceledAt: Date | null;
  hasCaktoSubscription: boolean;
  providerManagementConfigured: boolean;
  providerSyncError: boolean;
  providerSubscription: CaktoSubscriptionDetails | null;
  billingCycles: CaktoBillingCycle[];
};

export type CaktoWebhookPayload = {
  event: string;
  secret: string;
  data: Record<string, unknown>;
};

export type BillingTrialSetup = {
  plan: BillingPlan;
  billingInterval: BillingInterval;
  trialStartedAt: Date;
  trialEndsAt: Date;
  status?: SubscriptionStatus;
  affiliateCodeId?: string | null;
  /** "V2" quando os termos v2 já foram ativados; ausente = contrato legado. */
  pricingTermsVersion?: string | null;
  /** true quando o usuário foi criado a partir da ativação dos termos v2, sem trial. */
  freePlanEligible?: boolean | null;
};

export type CaktoSubscriptionMutation = {
  status: SubscriptionStatus;
  plan?: BillingPlan;
  billingInterval?: BillingInterval;
  checkoutReference?: string | null;
  caktoSubscriptionId?: string | null;
  caktoCustomerEmail?: string | null;
  caktoLastOrderId?: string | null;
  paymentMethod?: string | null;
  lastPaymentAt?: Date | null;
  accessEndsAt?: Date | null;
  canceledAt?: Date | null;
  pricingTermsVersion?: string;
};

export type AdminBillingOverview = {
  billingMode: BillingMode;
  automation: {
    autoRefundEnabled: boolean;
    gatewayConfigured: boolean;
    refundGraceMinutes: number;
  };
  summary: {
    totalSubscriptions: number;
    entitledUsers: number;
    usersWithPayment: number;
    subscriptionStatuses: Partial<Record<SubscriptionStatus, number>>;
    orphanStatuses: Partial<Record<CaktoOrphanPaymentStatus, number>>;
  };
  subscriptions: Array<{
    id: string;
    userId: string;
    userName: string;
    userEmail: string;
    userCreatedAt: Date;
    plan: BillingPlan;
    accessPlan: BillingAccessPlan;
    termsVersion: BillingTermsVersion;
    productAccessAllowed: boolean;
    orderQuota: BillingOrderQuota;
    entitlementEndsAt: Date | null;
    billingInterval: BillingInterval;
    status: SubscriptionStatus;
    trialStartedAt: Date;
    trialEndsAt: Date;
    accessEndsAt: Date | null;
    hasAccessNow: boolean;
    daysOnPlan: number;
    daysRemaining: number;
    entitlementSource: BillingEntitlementSource;
    manualAccess: AdminBillingManualAccess | null;
    affiliateCode: string | null;
    checkoutReference: string | null;
    caktoSubscriptionId: string | null;
    caktoCustomerEmail: string | null;
    caktoLastOrderId: string | null;
    paymentMethod: string | null;
    lastPaymentAt: Date | null;
    canceledAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  }>;
  orphanPayments: Array<{
    id: string;
    orderId: string;
    eventType: string;
    status: CaktoOrphanPaymentStatus;
    customerName: string | null;
    customerEmail: string | null;
    amount: string | null;
    paymentMethod: string | null;
    caktoSubscriptionId: string | null;
    checkoutReference: string | null;
    providerOrderStatus: string | null;
    paidAt: Date | null;
    refundEligibleAt: Date;
    refundAttemptCount: number;
    recurrenceCanceledAt: Date | null;
    refundRequestedAt: Date | null;
    refundedAt: Date | null;
    resolvedAt: Date | null;
    lastError: string | null;
    createdAt: Date;
    updatedAt: Date;
  }>;
  page: number;
  pageSize: number;
  total: number;
};

export type AdminBillingFilters = {
  page: number;
  pageSize: number;
  search?: string;
  status?: SubscriptionStatus;
  plan?: BillingPlan;
  billingInterval?: BillingInterval;
  accessSource?: "MANUAL" | "FREE";
};

export const ADMIN_CAKTO_WEBHOOK_FILTERS = [
  "incidents",
  "all",
  "received",
  "processing",
  "failed",
  "manual_review",
  "processed",
] as const;

export type AdminCaktoWebhookQuery = {
  page: number;
  status: (typeof ADMIN_CAKTO_WEBHOOK_FILTERS)[number];
  reference?: string;
};

export type OrphanRefundBatchResult = {
  enabled: boolean;
  gatewayConfigured: boolean;
  claimed: number;
  resolved: number;
  refundRequested: number;
  alreadyRefunded: number;
  deferred: number;
  manualReview: number;
};

export type CaktoWebhookBatchResult = {
  claimed: number;
  processed: number;
  deferred: number;
  manualReview: number;
};

export type BillingProviderSyncBatchResult = {
  claimed: number;
  completed: number;
  deferred: number;
  manualReview: number;
};

export type BillingMarketplaceReconciliationResult = {
  skipped: boolean;
  expiredSubscriptions: number;
  pastDueSubscriptions: number;
  suspendedAccounts: number;
  reactivatedAccounts: number;
  reconnectRequiredAccounts: number;
};
