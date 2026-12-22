import type {
  BillingInterval,
  BillingPlan,
} from "@prisma/client";
import type {
  AdminBillingFilters,
  AdminBillingOverview,
  BillingAccess,
  BillingProviderSyncBatchResult,
  BillingManagementOverview,
  BillingMarketplaceReconciliationResult,
  BillingOverview,
  BillingTrialSetup,
  CaktoWebhookBatchResult,
  CaktoWebhookPayload,
  OrphanRefundBatchResult,
} from "../billing.types";

export interface IBillingService {
  prepareTrial(input: {
    plan: BillingPlan;
    billingInterval: BillingInterval;
    affiliateCode?: string | null;
    userCreatedAt?: Date | null;
  }): Promise<BillingTrialSetup>;
  startTrial(input: {
    userId: string;
    plan: BillingPlan;
    billingInterval: BillingInterval;
    affiliateCode?: string | null;
  }): Promise<void>;
  activatePaidModeIfRequested(): Promise<void>;
  getPublicOffer(): Promise<{ plansV2Available: boolean }>;
  getAccess(userId: string): Promise<BillingAccess>;
  getOverview(userId: string): Promise<BillingOverview>;
  getManagementOverview(
    userId: string,
    options?: { includeFinancialDetails?: boolean },
  ): Promise<BillingManagementOverview>;
  changePlan(input: {
    userId: string;
    plan: BillingPlan;
    billingInterval?: BillingInterval;
  }): Promise<{ plan: BillingPlan; billingInterval: BillingInterval }>;
  changePaymentMethod(input: {
    userId: string;
    paymentMethod: "credit_card" | "pix";
  }): Promise<{ paymentMethod: "credit_card" | "pix" }>;
  cancelSubscription(userId: string): Promise<{
    status: string;
    accessEndsAt: Date;
  }>;
  createCheckout(input: {
    userId: string;
    plan?: BillingPlan;
    billingInterval?: BillingInterval;
  }): Promise<{ checkoutUrl: string }>;
  processCaktoWebhook(payload: CaktoWebhookPayload): Promise<{ duplicate: boolean }>;
  processPendingCaktoWebhooks(limit?: number): Promise<CaktoWebhookBatchResult>;
  processPendingProviderOperations(
    limit?: number,
  ): Promise<BillingProviderSyncBatchResult>;
  processPendingOrphanRefunds(limit?: number): Promise<OrphanRefundBatchResult>;
  reconcileMarketplaceAccess(
    userId?: string,
  ): Promise<BillingMarketplaceReconciliationResult>;
  getAdminBilling(input: AdminBillingFilters): Promise<AdminBillingOverview>;
}
