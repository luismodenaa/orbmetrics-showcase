import { META_CONVERSIONS_ENABLED, metaAmount } from "../meta-conversions/meta-conversions.types";
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  UnauthorizedException,
} from "@nestjs/common";
import {
  BillingInterval,
  BillingPlan,
  CaktoOrphanPaymentStatus,
  Prisma,
  SubscriptionStatus,
  SystemRole,
  type BillingManualAccess,
  type CaktoOrphanPayment,
  type CaktoWebhookEvent,
  type UserSubscription,
} from "@prisma/client";
import { addDays, addMinutes, addSeconds } from "date-fns";
import { createHash, randomUUID, timingSafeEqual } from "crypto";
import { resolveBillingEntitlement } from "./billing-entitlement";
import { evaluateOrderQuota } from "./billing-order-quota";
import {
  ORDER_QUOTA_SERVICE,
  type IOrderQuotaService,
} from "../order-quota/interfaces/i-order-quota.service";
import {
  BILLING_TERMS_V2_STORED,
  freePlanEligibility,
  termsAfterPurchase,
  termsForNewSubscription,
} from "./billing-terms";
import type { ICaktoBillingGateway } from "./interfaces/i-cakto-billing.gateway";
import type {
  IBillingRepository,
  SubscriptionCheckoutRecord,
  WebhookSubscriptionCandidates,
} from "./interfaces/i-billing.repository";
import type { IBillingOperationLock } from "./interfaces/i-billing-operation-lock";
import {
  BILLING_OPERATION_LOCK,
  BILLING_REPOSITORY,
  CAKTO_BILLING_GATEWAY,
} from "./billing.tokens";
import {
  BILLING_MONTHLY_RENEWAL_DAYS,
  CAKTO_PROVIDER_SYNC_MAX_ATTEMPTS,
  BILLING_TRIAL_DAYS,
  CAKTO_ORPHAN_REFUND_GRACE_MINUTES,
  CAKTO_ORPHAN_REFUND_MAX_ATTEMPTS,
  CAKTO_WEBHOOK_MAX_ATTEMPTS,
  type AdminBillingFilters,
  type AdminBillingOverview,
  type AdminCaktoWebhookQuery,
  type AdminBillingManualAccess,
  type BillingAccess,
  type BillingProviderSyncBatchResult,
  type BillingManagementOverview,
  type BillingManualAccessInput,
  type BillingManualAccessSummary,
  type ManualAccessTargetRecord,
  type BillingMarketplaceReconciliationResult,
  type BillingOverview,
  type BillingTrialSetup,
  type CaktoSubscriptionMutation,
  type CaktoWebhookBatchResult,
  type CaktoWebhookPayload,
  type OrphanRefundBatchResult,
} from "./billing.types";
import type { IBillingService } from "./interfaces/i-billing.service";
import { MarketplaceAccountService } from "../marketplace-accounts/marketplace-account.service";

const ACCESS_EVENTS = new Set([
  "purchase_approved",
  "purchase_refused",
  "subscription_renewed",
  "subscription_renewal_refused",
  "subscription_canceled",
  "refund",
  "chargeback",
]);

const REFUNDABLE_ORPHAN_EVENTS = new Set([
  "purchase_approved",
  "subscription_renewed",
]);

const TERMINAL_ACCESS_EVENTS = new Set([
  "subscription_canceled",
  "refund",
  "chargeback",
]);

const PROVIDER_CAUSAL_EVENTS = new Set([
  "purchase_approved",
  "subscription_renewed",
  ...TERMINAL_ACCESS_EVENTS,
]);

const BILLING_MODE_REFRESH_INTERVAL_MS = 15_000;
const PAID_MODE_ACTIVATION_ENV = "BILLING_ACTIVATE_PAID_MODE";
const PLANS_V2_ACTIVATION_ENV = "BILLING_ACTIVATE_PLANS_V2";
const AUTO_REFUND_ORPHANS_ENV = "CAKTO_AUTO_REFUND_ORPHAN_PAYMENTS";
const ORPHAN_REFUND_GRACE_ENV = "CAKTO_ORPHAN_REFUND_GRACE_MINUTES";
const ORPHAN_PROCESSING_STALE_MINUTES = 10;
const WEBHOOK_PROCESSING_STALE_MINUTES = 5;
const ADMIN_CAKTO_WEBHOOK_PAGE_SIZE = 25;
const ADMIN_CAKTO_WEBHOOK_HISTORY_DAYS = 30;
const PROVIDER_SYNC_STALE_MINUTES = 5;
const BILLING_DAY_MS = 86_400_000;

const PROVIDER_OPERATION = {
  CHANGE_PLAN: "change_plan",
  CHANGE_PAYMENT_METHOD: "change_payment_method",
  CANCEL_SUBSCRIPTION: "cancel_subscription",
} as const;

class CaktoWebhookIdentityConflictError extends Error {}
class CaktoWebhookCausalityError extends Error {}

function normalizeCode(value?: string | null): string | null {
  const normalized = value?.trim().toUpperCase();
  return normalized || null;
}

function stringValue(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function recordValue(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function dateValue(...values: unknown[]): Date | null {
  for (const value of values) {
    const raw = stringValue(value);
    if (!raw) continue;
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return null;
}

@Injectable()
export class BillingService implements IBillingService, OnModuleInit {
  private readonly logger = new Logger(BillingService.name);
  private paidModeActivatedAt: Date | null = null;
  private plansV2ActivatedAt: Date | null = null;
  private billingModeLoadedAt = 0;
  private billingModeRefresh: Promise<Date | null> | null = null;

  constructor(
    @Inject(BILLING_REPOSITORY)
    private readonly repository: IBillingRepository,
    @Inject(CAKTO_BILLING_GATEWAY)
    private readonly caktoGateway: ICaktoBillingGateway,
    @Inject(BILLING_OPERATION_LOCK)
    private readonly operationLock: IBillingOperationLock,
    private readonly marketplaceAccountService: MarketplaceAccountService,
    @Inject(ORDER_QUOTA_SERVICE)
    private readonly orderQuotaService: IOrderQuotaService,
  ) {}

  async onModuleInit(): Promise<void> {
    this.autoRefundOrphansEnabled();
    this.orphanRefundGraceMinutes();
    await this.activatePaidModeIfRequested();
    await this.activatePlansV2IfRequested();
  }

  /**
   * Ativa os termos v2 (Free para novos cadastros, cotas de pedidos, DRE e Curva ABC no Pro) uma única vez.
   * A variável apenas dispara a gravação em BillingConfiguration; depois disso o banco é a fonte de verdade e
   * voltar a variável para false não desativa. Assinaturas existentes continuam legadas.
   */
  async activatePlansV2IfRequested(): Promise<void> {
    if (!this.plansV2ActivationRequested()) return;
    const configuration = await this.repository.getBillingConfiguration();
    if (configuration?.plansV2ActivatedAt) return;
    const activatedAt = new Date();
    if (
      !configuration?.paidModeActivatedAt ||
      !(await this.orderQuotaService.hasCompletedCurrentBackfill(activatedAt))
    ) {
      this.logger.warn(
        "Termos v2 pendentes: confirme o modo pago e o backfill de pedidos e reinicie a API",
      );
      return;
    }
    const result = await this.repository.activatePlansV2({ activatedAt });
    this.plansV2ActivatedAt = result.configuration.plansV2ActivatedAt ?? null;
    this.logger.log(
      result.activatedNow
        ? "Termos v2 dos planos ativados; assinaturas existentes permanecem nos termos legados"
        : "Termos v2 dos planos já estavam ativados; nada foi alterado",
    );
  }

  async getPublicOffer(): Promise<{ plansV2Available: boolean }> {
    const configuration = await this.repository.getBillingConfiguration();
    return {
      plansV2Available: Boolean(
        configuration?.paidModeActivatedAt && configuration.plansV2ActivatedAt,
      ),
    };
  }

  async activatePaidModeIfRequested(): Promise<void> {
    if (!this.paidModeActivationRequested()) {
      await this.refreshPaidModeState(true);
      return;
    }

    const activatedAt = new Date();
    const result = await this.repository.activatePaidMode({
      activatedAt,
      trialEndsAt: addDays(activatedAt, BILLING_TRIAL_DAYS),
      eligibleStatuses: [
        SubscriptionStatus.TRIALING,
        SubscriptionStatus.EXPIRED,
        SubscriptionStatus.PAST_DUE,
      ],
    });
    this.paidModeActivatedAt = result.configuration.paidModeActivatedAt;
    this.plansV2ActivatedAt = result.configuration.plansV2ActivatedAt ?? null;
    this.billingModeLoadedAt = Date.now();

    if (result.activatedNow) {
      this.logger.log(
        `Billing pago ativado; ${result.trialSubscriptionsUpdated} trial(s) iniciado(s) por ${BILLING_TRIAL_DAYS} dias`,
      );
    } else {
      this.logger.log("Billing pago já estava ativado; nenhum trial foi reiniciado");
    }
  }

  async prepareTrial(input: {
    plan: BillingPlan;
    billingInterval: BillingInterval;
    affiliateCode?: string | null;
    /** Data do usuário para registrar a coorte de cadastro. Ausente = cadastro novo agora. */
    userCreatedAt?: Date | null;
  }): Promise<BillingTrialSetup> {
    const affiliateCode = normalizeCode(input.affiliateCode);
    const affiliate = affiliateCode
      ? await this.repository.findAffiliateByCode(affiliateCode)
      : null;
    if (affiliateCode && !affiliate) {
      throw new BadRequestException("Código de afiliado inválido ou inativo");
    }

    const configuration = await this.repository.getBillingConfiguration();
    const trialStartedAt = new Date();
    const startsWithoutTrial = Boolean(configuration?.plansV2ActivatedAt);
    const freePlanEligible = freePlanEligibility(
      configuration?.plansV2ActivatedAt,
      input.userCreatedAt === undefined ? trialStartedAt : input.userCreatedAt,
    );
    return {
      plan: input.plan,
      billingInterval: input.billingInterval,
      trialStartedAt,
      trialEndsAt: startsWithoutTrial ? trialStartedAt : addDays(trialStartedAt, BILLING_TRIAL_DAYS),
      ...(startsWithoutTrial ? { status: SubscriptionStatus.EXPIRED } : {}),
      affiliateCodeId: affiliate?.id,
      pricingTermsVersion: termsForNewSubscription(configuration?.plansV2ActivatedAt),
      freePlanEligible,
    };
  }

  async startTrial(input: {
    userId: string;
    plan: BillingPlan;
    billingInterval: BillingInterval;
    affiliateCode?: string | null;
  }): Promise<void> {
    // A coorte de cadastro usa User.createdAt, mesmo quando a assinatura é criada posteriormente.
    const userCreatedAt = await this.repository.findUserCreatedAt(input.userId);
    const trial = await this.prepareTrial({ ...input, userCreatedAt });
    await this.repository.ensureTrial({
      userId: input.userId,
      ...trial,
    });
  }

  async getAccess(userId: string): Promise<BillingAccess> {
    const [subscription, paidModeActivatedAt] = await Promise.all([
      this.repository.findSubscriptionByUserId(userId),
      this.refreshPaidModeState(),
    ]);
    if (!subscription) {
      throw new NotFoundException("Assinatura não encontrada");
    }

    return this.accessForSubscription(subscription, paidModeActivatedAt);
  }

  private async accessForSubscription(
    subscription: {
      userId: string;
      plan: BillingPlan;
      billingInterval: BillingInterval;
      status: SubscriptionStatus;
      trialEndsAt: Date;
      accessEndsAt: Date | null;
      pricingTermsVersion?: string | null;
      freePlanEligible?: boolean | null;
      firstMarketplaceConnectedAt?: Date | null;
      manualAccess?: BillingManualAccess | null;
    },
    paidModeActivatedAt: Date | null,
  ): Promise<BillingAccess> {
    const now = new Date();
    const manualAccess = this.manualAccessSummary(subscription.manualAccess, now);
    const entitlement = resolveBillingEntitlement(
      subscription,
      paidModeActivatedAt ? "PAID" : "BETA",
      now,
      this.plansV2ActivatedAt !== null,
    );
    // A medição só é lida quando o contrato tem limite. Erro de banco sobe (nunca falha aberto) e medição incompleta
    // aparece como NOT_READY: sem used inventado e com o produto indisponível (transitório), nunca liberado.
    const orderQuota = evaluateOrderQuota({
      limit: entitlement.orderLimit,
      usage:
        entitlement.orderLimit === null
          ? null
          : await this.orderQuotaService.getUsage(subscription.userId, now),
      now,
      trialEndsAt: entitlement.orderQuotaTrialEndsAt,
    });
    const shared = {
      accessPlan: entitlement.accessPlan,
      termsVersion: entitlement.termsVersion,
      accessFeatures: entitlement.features,
      collectionAllowed: entitlement.collectionAllowed,
      productAccessAllowed: entitlement.allowed && !orderQuota.blocked && !orderQuota.unavailable,
      orderQuota,
      entitlementSource: entitlement.entitlementSource,
      manualAccess,
    };

    if (!paidModeActivatedAt) {
      return {
        allowed: true,
        billingMode: "BETA",
        paidModeActivatedAt: null,
        plan: subscription.plan,
        billingInterval: subscription.billingInterval,
        status: subscription.status,
        trialEndsAt: subscription.trialEndsAt,
        accessEndsAt: subscription.accessEndsAt,
        daysRemaining: 0,
        ...shared,
      };
    }

    const { trialAllowed, activePaidAllowed } = entitlement;
    const entitlementEnd = manualAccess
      ? manualAccess.endsAt
      : trialAllowed
        ? subscription.trialEndsAt
        : entitlement.paidAllowed
          ? subscription.accessEndsAt
          : entitlement.entitlementSource === "FREE"
            ? null
            : subscription.accessEndsAt;
    const daysRemaining = entitlementEnd
      ? Math.max(0, Math.ceil((entitlementEnd.getTime() - now.getTime()) / 86_400_000))
      : 0;

    return {
      allowed: entitlement.allowed,
      billingMode: "PAID",
      paidModeActivatedAt,
      plan: subscription.plan,
      billingInterval: subscription.billingInterval,
      status:
        subscription.status === SubscriptionStatus.TRIALING && !trialAllowed
          ? SubscriptionStatus.EXPIRED
          : subscription.status === SubscriptionStatus.ACTIVE && !activePaidAllowed
            ? SubscriptionStatus.PAST_DUE
            : subscription.status,
      trialEndsAt: subscription.trialEndsAt,
      accessEndsAt: subscription.accessEndsAt,
      daysRemaining,
      ...shared,
    };
  }

  async getOverview(userId: string): Promise<BillingOverview> {
    const [subscription, paidModeActivatedAt] = await Promise.all([
      this.repository.findForCheckout(userId),
      this.refreshPaidModeState(),
    ]);
    if (!subscription) throw new NotFoundException("Assinatura não encontrada");

    return this.overviewForSubscription(subscription, paidModeActivatedAt);
  }

  private async overviewForSubscription(
    subscription: SubscriptionCheckoutRecord,
    paidModeActivatedAt: Date | null,
  ): Promise<BillingOverview> {
    const access = await this.accessForSubscription(subscription, paidModeActivatedAt);
    return {
      ...access,
      trialStartedAt: subscription.trialStartedAt,
      affiliateCode: subscription.affiliateCode?.code ?? null,
      checkoutConfigured: Boolean(
        this.checkoutUrlForSelection(access.plan, subscription.billingInterval),
      ),
      checkoutConfiguredOptions: Object.values(BillingPlan).flatMap((plan) =>
        Object.values(BillingInterval).flatMap((billingInterval) =>
          this.checkoutUrlForSelection(plan, billingInterval)
            ? [{ plan, billingInterval }]
            : [],
        ),
      ),
    };
  }

  async getManagementOverview(
    userId: string,
    options: { includeFinancialDetails?: boolean } = {},
  ): Promise<BillingManagementOverview> {
    const [subscription, paidModeActivatedAt] = await Promise.all([
      this.repository.findForCheckout(userId),
      this.refreshPaidModeState(),
    ]);
    if (!subscription) throw new NotFoundException("Assinatura não encontrada");
    const overview = await this.overviewForSubscription(subscription, paidModeActivatedAt);

    const includeFinancialDetails = options.includeFinancialDetails ?? true;
    let providerSubscription = null;
    let billingCycles: Awaited<
      ReturnType<ICaktoBillingGateway["listBillingCycles"]>
    > = [];
    let providerSyncError = false;
    if (
      includeFinancialDetails &&
      subscription.caktoSubscriptionId &&
      this.caktoGateway.isConfigured()
    ) {
      const [detailsResult, cyclesResult] = await Promise.allSettled([
        this.caktoGateway.retrieveSubscription(subscription.caktoSubscriptionId),
        this.caktoGateway.listBillingCycles(subscription.caktoSubscriptionId),
      ]);
      if (detailsResult.status === "fulfilled") {
        providerSubscription = detailsResult.value;
      } else {
        providerSyncError = true;
      }
      if (cyclesResult.status === "fulfilled") {
        billingCycles = cyclesResult.value;
      } else {
        providerSyncError = true;
      }
    }

    return {
      ...overview,
      paymentMethod: includeFinancialDetails ? subscription.paymentMethod : null,
      lastPaymentAt: includeFinancialDetails ? subscription.lastPaymentAt : null,
      canceledAt: subscription.canceledAt,
      hasCaktoSubscription: Boolean(subscription.caktoSubscriptionId),
      providerManagementConfigured: this.caktoGateway.isConfigured(),
      providerSyncError,
      providerSubscription,
      billingCycles,
    };
  }

  async changePlan(input: {
    userId: string;
    plan: BillingPlan;
    billingInterval?: BillingInterval;
  }) {
    return this.operationLock.runExclusive(input.userId, () =>
      this.changePlanUnlocked(input),
    );
  }

  private async changePlanUnlocked(input: {
    userId: string;
    plan: BillingPlan;
    billingInterval?: BillingInterval;
  }) {
    const current = await this.repository.findForCheckout(input.userId);
    if (!current) throw new NotFoundException("Assinatura não encontrada");
    if (this.isManualAccessActive(current.manualAccess, new Date())) {
      throw new ConflictException(
        "O plano é definido pela cortesia vigente. Solicite a alteração ao suporte da OrbMetrics.",
      );
    }
    const billingInterval = input.billingInterval ?? current.billingInterval;
    if (current.plan === input.plan && current.billingInterval === billingInterval) {
      return { plan: current.plan, billingInterval: current.billingInterval };
    }

    if (current.status === SubscriptionStatus.TRIALING) {
      await this.repository.applyWebhookMutation(current.id, {
        status: current.status,
        plan: input.plan,
        billingInterval,
        checkoutReference: null,
      });
      return { plan: input.plan, billingInterval };
    }

    if (current.status !== SubscriptionStatus.ACTIVE || !current.caktoSubscriptionId) {
      throw new ConflictException(
        "Escolha o novo plano e conclua o pagamento para reativar sua assinatura.",
      );
    }
    const offerId = this.offerIdForSelection(input.plan, billingInterval);
    if (!offerId) {
      throw new ConflictException(
        `Oferta da Cakto não configurada para o plano ${input.plan} ${billingInterval}`,
      );
    }

    const configuration = await this.repository.getBillingConfiguration();
    const pricingTermsVersion = termsForNewSubscription(configuration?.plansV2ActivatedAt);
    await this.scheduleAndExecuteProviderOperation(current.id, {
      operation: PROVIDER_OPERATION.CHANGE_PLAN,
      payload: {
        providerSubscriptionId: current.caktoSubscriptionId,
        offerId,
        plan: input.plan,
        billingInterval,
        ...(pricingTermsVersion ? { pricingTermsVersion } : {}),
      },
    });
    return { plan: input.plan, billingInterval };
  }

  async changePaymentMethod(_input: {
    userId: string;
    paymentMethod: "credit_card" | "pix";
  }): Promise<{ paymentMethod: "credit_card" | "pix" }> {
    throw new ConflictException(
      "Para alterar o método de pagamento, cancele a assinatura atual e faça uma nova.",
    );
  }

  async cancelSubscription(userId: string) {
    return this.operationLock.runExclusive(userId, () =>
      this.cancelSubscriptionUnlocked(userId),
    );
  }

  private async cancelSubscriptionUnlocked(userId: string) {
    const current = await this.repository.findForCheckout(userId);
    if (!current) throw new NotFoundException("Assinatura não encontrada");
    if (
      (current.status !== SubscriptionStatus.ACTIVE &&
        current.status !== SubscriptionStatus.PAST_DUE) ||
      !current.caktoSubscriptionId
    ) {
      throw new ConflictException(
        "Não há uma assinatura ativa ou em recuperação para cancelar.",
      );
    }

    const canceledAt = new Date();
    const accessEndsAt = current.accessEndsAt ?? canceledAt;
    await this.scheduleAndExecuteProviderOperation(current.id, {
      operation: PROVIDER_OPERATION.CANCEL_SUBSCRIPTION,
      payload: {
        providerSubscriptionId: current.caktoSubscriptionId,
        accessEndsAt: accessEndsAt.toISOString(),
        canceledAt: canceledAt.toISOString(),
      },
    });
    await this.reconcileMarketplaceAccess(userId);
    return {
      status: SubscriptionStatus.CANCELED,
      accessEndsAt,
    };
  }

  async createCheckout(input: {
    userId: string;
    plan?: BillingPlan;
    billingInterval?: BillingInterval;
  }): Promise<{ checkoutUrl: string }> {
    return this.operationLock.runExclusive(input.userId, () =>
      this.createCheckoutUnlocked(input),
    );
  }

  private async createCheckoutUnlocked(input: {
    userId: string;
    plan?: BillingPlan;
    billingInterval?: BillingInterval;
  }): Promise<{ checkoutUrl: string }> {
    const current = await this.repository.findForCheckout(input.userId);
    if (!current) throw new NotFoundException("Assinatura não encontrada");
    if (this.isManualAccessActive(current.manualAccess, new Date())) {
      throw new ConflictException(
        "Seu acesso foi concedido pela OrbMetrics e não exige pagamento. Para assinar, solicite a revogação da cortesia.",
      );
    }
    if (
      current.status === SubscriptionStatus.ACTIVE ||
      (current.status === SubscriptionStatus.PAST_DUE && current.caktoSubscriptionId)
    ) {
      throw new ConflictException(
        current.status === SubscriptionStatus.ACTIVE
          ? "Sua assinatura já está ativa. Use a opção de alterar plano para evitar uma cobrança duplicada."
          : "Sua assinatura ainda está em recuperação na Cakto. Cancele a assinatura atual antes de iniciar uma nova para evitar uma recorrência duplicada.",
      );
    }

    if (!(await this.refreshPaidModeState(true))) {
      throw new ConflictException(
        "O checkout será liberado quando o período beta da OrbMetrics terminar.",
      );
    }

    const plan = input.plan ?? current.plan;
    const billingInterval = input.billingInterval ?? current.billingInterval;
    const baseUrl = this.checkoutUrlForSelection(plan, billingInterval);
    if (!baseUrl) {
      throw new ConflictException(
        `Checkout da Cakto não configurado para o plano ${plan} ${billingInterval}`,
      );
    }

    let url: URL;
    try {
      url = new URL(baseUrl);
    } catch {
      throw new ConflictException(`URL de checkout inválida para o plano ${plan}`);
    }
    if (process.env.NODE_ENV === "production" && url.protocol !== "https:") {
      throw new ConflictException("O checkout da Cakto precisa usar HTTPS");
    }

    const reusableCheckoutReference =
      current.checkoutReference &&
      current.plan === plan &&
      current.billingInterval === billingInterval
        ? current.checkoutReference
        : null;
    const checkoutReference = reusableCheckoutReference ?? `orb_${randomUUID()}`;
    const subscription = reusableCheckoutReference
      ? current
      : await this.repository.prepareCheckout({
          userId: input.userId,
          plan,
          billingInterval,
          checkoutReference,
        });

    url.searchParams.set("sck", checkoutReference);
    url.searchParams.set("name", subscription.user.name);
    url.searchParams.set("email", subscription.user.email);
    const phone = this.caktoPhone(subscription.user.phoneNumber);
    if (phone) url.searchParams.set("phone", phone);
    if (subscription.affiliateCode?.caktoAffiliateCode) {
      url.searchParams.set("affiliate", subscription.affiliateCode.caktoAffiliateCode);
    }
    url.searchParams.set("utm_source", "orbmetrics");
    url.searchParams.set("utm_medium", "app");
    url.searchParams.set(
      "utm_campaign",
      `subscription_${plan.toLowerCase()}_${billingInterval.toLowerCase()}`,
    );

    return { checkoutUrl: url.toString() };
  }

  async grantManualAccess(
    input: BillingManualAccessInput,
  ): Promise<AdminBillingManualAccess> {
    return this.operationLock.runExclusive(input.userId, async () => {
      const now = new Date();
      const normalized = this.normalizeManualAccessInput(input, now);
      const target = await this.manualAccessTarget(input.userId);
      if (this.isManualAccessActive(target.manualAccess, now)) {
        throw new ConflictException("O usuário já possui uma cortesia ativa.");
      }
      this.assertManualAccessDoesNotOverlapCakto(target);

      const manualAccess = await this.repository.createManualAccess({
        userId: input.userId,
        plan: input.plan,
        grantedAt: now,
        endsAt: normalized.endsAt,
        reason: normalized.reason,
        grantedByAdminId: input.adminUserId,
      });
      await this.reconcileMarketplaceAccessBestEffort(
        input.userId,
        "manual-access-granted",
      );
      return this.adminManualAccess(manualAccess, now);
    });
  }

  async updateManualAccess(
    input: BillingManualAccessInput,
  ): Promise<AdminBillingManualAccess> {
    return this.operationLock.runExclusive(input.userId, async () => {
      const now = new Date();
      const normalized = this.normalizeManualAccessInput(input, now);
      const target = await this.manualAccessTarget(input.userId);
      if (!this.isManualAccessActive(target.manualAccess, now)) {
        throw new ConflictException("O usuário não possui uma cortesia ativa para editar.");
      }
      this.assertManualAccessDoesNotOverlapCakto(target);

      const manualAccess = await this.repository.updateManualAccess({
        userId: input.userId,
        plan: input.plan,
        endsAt: normalized.endsAt,
        reason: normalized.reason,
      });
      return this.adminManualAccess(manualAccess, now);
    });
  }

  async revokeManualAccess(input: {
    userId: string;
    adminUserId: string;
    reason: string;
  }): Promise<{ revoked: boolean }> {
    return this.operationLock.runExclusive(input.userId, async () => {
      const reason = this.normalizeManualAccessReason(input.reason);
      const revokedAt = new Date();
      const manualAccess = await this.repository.revokeManualAccess({
        userId: input.userId,
        revokedAt,
        revokedByAdminId: input.adminUserId,
        revokeReason: reason,
      });
      if (!manualAccess) return { revoked: false };
      await this.reconcileMarketplaceAccessBestEffort(
        input.userId,
        "manual-access-revoked",
      );
      return { revoked: true };
    });
  }

  async processCaktoWebhook(
    payload: CaktoWebhookPayload,
  ): Promise<{ duplicate: boolean }> {
    this.validateWebhookSecret(payload.secret);
    const eventType = stringValue(payload.event);
    if (!eventType) throw new BadRequestException("Evento Cakto inválido");
    const data = recordValue(payload.data);
    if (!data) throw new BadRequestException("Payload Cakto inválido");

    const orderId = stringValue(data.id);
    const subscriptionId = this.subscriptionId(eventType, data);
    const externalEventKey = this.externalEventKey(eventType, data);
    const shouldProcess = await this.repository.beginWebhookEvent({
      externalEventKey,
      eventType,
      orderId,
      subscriptionId,
      payload: {
        event: eventType,
        secret: "[REDACTED]",
        data,
      } as Prisma.InputJsonValue,
    });
    return { duplicate: !shouldProcess };
  }

  async processPendingCaktoWebhooks(
    limit = 25,
  ): Promise<CaktoWebhookBatchResult> {
    const now = new Date();
    const events = await this.repository.claimPendingWebhookEvents({
      now,
      staleBefore: addMinutes(now, -WEBHOOK_PROCESSING_STALE_MINUTES),
      limit,
    });
    const result: CaktoWebhookBatchResult = {
      claimed: events.length,
      processed: 0,
      deferred: 0,
      manualReview: 0,
    };

    for (const event of events) {
      let reconciliationUserId: string | null = null;
      try {
        reconciliationUserId = await this.processClaimedWebhookEvent(event);
        await this.repository.finishWebhookEvent(event.id);
        result.processed += 1;
      } catch (error: unknown) {
        const message = this.safeErrorMessage(error);
        const manualReview =
          error instanceof CaktoWebhookIdentityConflictError ||
          error instanceof CaktoWebhookCausalityError ||
          event.processingAttemptCount >= CAKTO_WEBHOOK_MAX_ATTEMPTS;
        const backoffSeconds = Math.min(
          900,
          10 * 2 ** Math.max(0, event.processingAttemptCount - 1),
        );
        await this.repository.rescheduleWebhookEvent({
          id: event.id,
          nextAttemptAt: addSeconds(new Date(), backoffSeconds),
          error: message,
          manualReview,
        });
        if (manualReview) result.manualReview += 1;
        else result.deferred += 1;
        this.logger.error(
          `Falha ao processar webhook Cakto event=${event.externalEventKey} tentativa=${event.processingAttemptCount}: ${message}`,
        );
        continue;
      }

      if (reconciliationUserId) {
        await this.reconcileMarketplaceAccessBestEffort(
          reconciliationUserId,
          `webhook=${event.externalEventKey}`,
        );
      }
    }
    return result;
  }

  async processPendingOrphanRefunds(limit = 10): Promise<OrphanRefundBatchResult> {
    const enabled = this.autoRefundOrphansEnabled();
    const gatewayConfigured = this.caktoGateway.isConfigured();
    const result: OrphanRefundBatchResult = {
      enabled,
      gatewayConfigured,
      claimed: 0,
      resolved: 0,
      refundRequested: 0,
      alreadyRefunded: 0,
      deferred: 0,
      manualReview: 0,
    };
    if (!enabled || !gatewayConfigured) return result;

    const now = new Date();
    const claims = await this.repository.claimDueOrphanPayments({
      now,
      staleBefore: addMinutes(now, -ORPHAN_PROCESSING_STALE_MINUTES),
      limit,
    });
    result.claimed = claims.length;

    for (const orphan of claims) {
      try {
        const outcome = await this.processOrphanRefund(orphan);
        if (outcome === "resolved") result.resolved += 1;
        if (outcome === "refund_requested") result.refundRequested += 1;
        if (outcome === "already_refunded") result.alreadyRefunded += 1;
      } catch (error: unknown) {
        const message = this.safeErrorMessage(error);
        const manualReview =
          orphan.refundAttemptCount >= CAKTO_ORPHAN_REFUND_MAX_ATTEMPTS;
        const backoffMinutes = Math.min(
          360,
          5 * 2 ** Math.max(0, orphan.refundAttemptCount - 1),
        );
        await this.repository.rescheduleOrphanPayment({
          id: orphan.id,
          nextAttemptAt: addMinutes(new Date(), backoffMinutes),
          error: message,
          manualReview,
        });
        if (manualReview) result.manualReview += 1;
        else result.deferred += 1;
        this.logger.error(
          `Falha ao tratar pagamento Cakto órfão order=${orphan.orderId} tentativa=${orphan.refundAttemptCount}: ${message}`,
        );
      }
    }
    return result;
  }

  async processPendingProviderOperations(
    limit = 10,
  ): Promise<BillingProviderSyncBatchResult> {
    const now = new Date();
    const operations = await this.repository.claimDueProviderOperations({
      now,
      staleBefore: addMinutes(now, -PROVIDER_SYNC_STALE_MINUTES),
      limit,
    });
    const result: BillingProviderSyncBatchResult = {
      claimed: operations.length,
      completed: 0,
      deferred: 0,
      manualReview: 0,
    };

    for (const operation of operations) {
      try {
        await this.operationLock.runExclusive(operation.userId, () =>
          this.executeClaimedProviderOperation(operation),
        );
        result.completed += 1;
      } catch (error: unknown) {
        const outcome = await this.recoverProviderOperation(operation, error);
        result[outcome] += 1;
      }
    }
    return result;
  }

  async reconcileMarketplaceAccess(
    userId?: string,
  ): Promise<BillingMarketplaceReconciliationResult> {
    if (!(await this.refreshPaidModeState(Boolean(userId)))) {
      return {
        skipped: true,
        expiredSubscriptions: 0,
        pastDueSubscriptions: 0,
        suspendedAccounts: 0,
        reactivatedAccounts: 0,
        reconnectRequiredAccounts: 0,
      };
    }

    const now = new Date();
    const expiration = await this.repository.expireSubscriptions({ now, userId });
    const marketplaces = await this.marketplaceAccountService.reconcileBillingAccess({
      now,
      userId,
      freePlanAvailable: this.plansV2ActivatedAt !== null,
    });

    return {
      skipped: false,
      ...expiration,
      ...marketplaces,
    };
  }

  async getAdminBilling(input: AdminBillingFilters): Promise<AdminBillingOverview> {
    const paidModeActivatedAt = await this.refreshPaidModeState();
    const billingMode = paidModeActivatedAt ? "PAID" : "BETA";
    const freePlanAvailable = billingMode === "PAID" && this.plansV2ActivatedAt !== null;
    const now = new Date();
    const data = await this.repository.getAdminBilling(input, now, billingMode === "PAID", freePlanAvailable);
    const rows = data.subscriptions.map((subscription) => ({
      subscription,
      entitlement: resolveBillingEntitlement(subscription, billingMode, now, freePlanAvailable),
    }));
    const meteredOwners = rows
      .filter(({ entitlement }) => entitlement.orderLimit !== null)
      .map(({ subscription }) => subscription.userId);
    const usage = meteredOwners.length
      ? await this.orderQuotaService.getUsageByOwner(meteredOwners, now)
      : null;
    const subscriptionStatuses: Partial<Record<SubscriptionStatus, number>> = {};
    for (const item of data.statusCounts) {
      subscriptionStatuses[item.status] = item.count;
    }
    const orphanStatuses: Partial<Record<CaktoOrphanPaymentStatus, number>> = {};
    for (const item of data.orphanStatusCounts) {
      orphanStatuses[item.status] = item.count;
    }

    return {
      billingMode,
      automation: {
        autoRefundEnabled: this.autoRefundOrphansEnabled(),
        gatewayConfigured: this.caktoGateway.isConfigured(),
        refundGraceMinutes: this.orphanRefundGraceMinutes(),
      },
      summary: {
        totalSubscriptions: data.statusCounts.reduce(
          (total, item) => total + item.count,
          0,
        ),
        entitledUsers: data.entitledCount,
        usersWithPayment: data.paidCount,
        subscriptionStatuses,
        orphanStatuses,
      },
      subscriptions: rows.map(({ subscription, entitlement }) => {
        const manualAccess = subscription.manualAccess
          ? this.adminManualAccess(subscription.manualAccess, now)
          : null;
        const entitlementEnd = {
          MANUAL: manualAccess?.endsAt ?? null,
          TRIAL: subscription.trialEndsAt,
          CAKTO: subscription.accessEndsAt,
          FREE: null,
        }[entitlement.entitlementSource ?? "FREE"];
        const orderQuota = evaluateOrderQuota({
          limit: entitlement.orderLimit,
          usage: usage?.get(subscription.userId),
          now,
          trialEndsAt: entitlement.orderQuotaTrialEndsAt,
        });
        return {
          id: subscription.id,
          userId: subscription.userId,
          userName: subscription.user.name,
          userEmail: subscription.user.email,
          userCreatedAt: subscription.user.createdAt,
          plan: manualAccess?.active ? manualAccess.plan : subscription.plan,
          accessPlan: entitlement.accessPlan,
          termsVersion: entitlement.termsVersion,
          productAccessAllowed: entitlement.allowed && !orderQuota.blocked && !orderQuota.unavailable,
          orderQuota,
          entitlementEndsAt: entitlementEnd,
          billingInterval: subscription.billingInterval,
          status: subscription.status,
          trialStartedAt: subscription.trialStartedAt,
          trialEndsAt: subscription.trialEndsAt,
          accessEndsAt: subscription.accessEndsAt,
          hasAccessNow: entitlement.allowed,
          daysOnPlan: Math.max(
            0,
            Math.floor(
              (now.getTime() - subscription.trialStartedAt.getTime()) / 86_400_000,
            ),
          ),
          daysRemaining: entitlementEnd
            ? Math.max(
                0,
                Math.ceil((entitlementEnd.getTime() - now.getTime()) / 86_400_000),
              )
            : 0,
          entitlementSource: entitlement.entitlementSource,
          manualAccess,
          affiliateCode: subscription.affiliateCode?.code ?? null,
          checkoutReference: subscription.checkoutReference,
          caktoSubscriptionId: subscription.caktoSubscriptionId,
          caktoCustomerEmail: subscription.caktoCustomerEmail,
          caktoLastOrderId: subscription.caktoLastOrderId,
          paymentMethod: subscription.paymentMethod,
          lastPaymentAt: subscription.lastPaymentAt,
          canceledAt: subscription.canceledAt,
          createdAt: subscription.createdAt,
          updatedAt: subscription.updatedAt,
        };
      }),
      orphanPayments: data.orphanPayments.map((orphan) => ({
        id: orphan.id,
        orderId: orphan.orderId,
        eventType: orphan.eventType,
        status: orphan.status,
        customerName: orphan.customerName,
        customerEmail: orphan.customerEmail,
        amount: orphan.amount,
        paymentMethod: orphan.paymentMethod,
        caktoSubscriptionId: orphan.caktoSubscriptionId,
        checkoutReference: orphan.checkoutReference,
        providerOrderStatus: orphan.providerOrderStatus,
        paidAt: orphan.paidAt,
        refundEligibleAt: orphan.refundEligibleAt,
        refundAttemptCount: orphan.refundAttemptCount,
        recurrenceCanceledAt: orphan.recurrenceCanceledAt,
        refundRequestedAt: orphan.refundRequestedAt,
        refundedAt: orphan.refundedAt,
        resolvedAt: orphan.resolvedAt,
        lastError: orphan.lastError,
        createdAt: orphan.createdAt,
        updatedAt: orphan.updatedAt,
      })),
      page: input.page,
      pageSize: input.pageSize,
      total: data.total,
    };
  }

  async listAdminCaktoWebhooks(input: AdminCaktoWebhookQuery) {
    const now = new Date();
    const pageSize = ADMIN_CAKTO_WEBHOOK_PAGE_SIZE;
    const staleBefore = addMinutes(now, -WEBHOOK_PROCESSING_STALE_MINUTES);
    const records = await this.repository.listAdminCaktoWebhooks({
      ...input,
      from: addDays(now, -ADMIN_CAKTO_WEBHOOK_HISTORY_DAYS),
      staleBefore,
      pageSize,
    });
    return {
      page: input.page,
      hasNextPage: records.length > pageSize,
      events: records.slice(0, pageSize).map((record) => ({
        id: record.id,
        eventType: this.adminWebhookReference(record.eventType),
        orderId: this.adminWebhookReference(record.orderId),
        subscriptionId: this.adminWebhookReference(record.subscriptionId),
        status: record.processingStatus,
        stalled:
          (record.processingStatus === "received" && record.nextProcessingAttemptAt <= staleBefore) ||
          (record.processingStatus === "processing" &&
            (!record.processingStartedAt || record.processingStartedAt <= staleBefore)),
        attempts: record.processingAttemptCount,
        nextAttemptAt: record.processingStatus === "failed" ? record.nextProcessingAttemptAt : null,
        receivedAt: record.createdAt,
        updatedAt: record.updatedAt,
        processedAt: record.processedAt,
        diagnosis: this.adminWebhookDiagnosis(record.processingError),
      })),
    };
  }

  private adminWebhookReference(value: string | null): string | null {
    return value && /^[a-zA-Z0-9_-]+$/.test(value) ? value : null;
  }

  private adminWebhookDiagnosis(error: string | null): string | null {
    if (!error) return null;
    // O histórico pode conter mensagens de terceiros. Retorne somente textos fixos.
    if (/^Payload persistido inválido/.test(error)) return "Evento persistido inválido";
    if (/^(Identificadores fortes|E-mail do webhook|Vínculo do webhook)/.test(error)) {
      return "Conflito no vínculo com uma assinatura";
    }
    if (/^(Evento (terminal )?Cakto|Cancelamento Cakto).* sem /.test(error)) {
      return "Identificador ou data do provedor ausente";
    }
    if (/^A Cakto limitou/.test(error)) return "Limite de requisições da Cakto";
    if (/^(A Cakto recusou as credenciais|Não foi possível autenticar|A Cakto retornou um token inválido|Gestão da assinatura indisponível)/.test(error)) {
      return "Falha na autenticação com a Cakto";
    }
    if (/^A Cakto (não respondeu|está temporariamente indisponível)/.test(error)) {
      return "Cakto indisponível";
    }
    return "Falha de processamento. Consulte os logs do worker pelo horário e pela referência.";
  }

  listAffiliateCodes() {
    return this.repository.listAffiliateCodes();
  }

  async createAffiliateCode(input: {
    code: string;
    affiliateEmail: string;
    caktoAffiliateCode?: string | null;
    active?: boolean;
  }) {
    const code = normalizeCode(input.code);
    if (!code) throw new BadRequestException("Código de afiliado obrigatório");
    try {
      return await this.repository.createAffiliateCode({
        code,
        affiliateEmail: input.affiliateEmail.trim().toLowerCase(),
        caktoAffiliateCode: input.caktoAffiliateCode?.trim() || code,
        active: input.active ?? true,
      });
    } catch (error: unknown) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("Código de afiliado já cadastrado");
      }
      throw error;
    }
  }

  async updateAffiliateCode(
    id: string,
    input: Partial<{
      code: string;
      affiliateEmail: string;
      caktoAffiliateCode: string;
      active: boolean;
    }>,
  ) {
    const normalized = {
      ...(input.code !== undefined ? { code: normalizeCode(input.code) ?? "" } : {}),
      ...(input.affiliateEmail !== undefined
        ? { affiliateEmail: input.affiliateEmail.trim().toLowerCase() }
        : {}),
      ...(input.caktoAffiliateCode !== undefined
        ? { caktoAffiliateCode: input.caktoAffiliateCode.trim() }
        : {}),
      ...(input.active !== undefined ? { active: input.active } : {}),
    };
    if ("code" in normalized && !normalized.code) {
      throw new BadRequestException("Código de afiliado obrigatório");
    }
    try {
      return await this.repository.updateAffiliateCode(id, normalized);
    } catch (error: unknown) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("Código de afiliado já cadastrado");
      }
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
        throw new NotFoundException("Afiliado não encontrado");
      }
      throw error;
    }
  }

  private async scheduleAndExecuteProviderOperation(
    subscriptionId: string,
    input: {
      operation: string;
      payload: Prisma.InputJsonValue;
    },
  ): Promise<void> {
    const now = new Date();
    const scheduled = await this.repository.scheduleProviderOperation({
      subscriptionId,
      operation: input.operation,
      payload: input.payload,
      requestedAt: now,
    });
    if (!scheduled) {
      throw new ConflictException(
        "Existe uma sincronização pendente com a Cakto. Aguarde a conclusão antes de fazer outra alteração.",
      );
    }
    const operation = await this.repository.claimProviderOperation({
      subscriptionId,
      now,
      staleBefore: addMinutes(now, -PROVIDER_SYNC_STALE_MINUTES),
    });
    if (!operation) {
      throw new ConflictException(
        "A alteração foi registrada e será sincronizada com a Cakto em instantes.",
      );
    }
    try {
      await this.executeClaimedProviderOperation(operation);
    } catch (error: unknown) {
      await this.recoverProviderOperation(operation, error);
      throw error;
    }
  }

  private async executeClaimedProviderOperation(
    subscription: UserSubscription,
  ): Promise<void> {
    const operation = subscription.pendingProviderOperation;
    const payload = recordValue(subscription.pendingProviderPayload);
    if (!operation || !payload) {
      throw new Error("Operação pendente da Cakto sem payload persistido");
    }
    const providerSubscriptionId = stringValue(payload.providerSubscriptionId);
    if (!providerSubscriptionId) {
      throw new Error("Operação pendente da Cakto sem subscriptionId");
    }

    let mutation: CaktoSubscriptionMutation;
    if (operation === PROVIDER_OPERATION.CHANGE_PLAN) {
      const offerId = stringValue(payload.offerId);
      const plan = this.billingPlanValue(payload.plan);
      const billingInterval = this.billingIntervalValue(payload.billingInterval);
      if (!offerId || !plan || !billingInterval) {
        throw new Error("Operação de troca de plano da Cakto inválida");
      }
      await this.caktoGateway.changePlan(providerSubscriptionId, offerId);
      mutation = {
        status: subscription.status,
        plan,
        billingInterval,
        checkoutReference: null,
        ...(payload.pricingTermsVersion === BILLING_TERMS_V2_STORED
          ? { pricingTermsVersion: BILLING_TERMS_V2_STORED }
          : {}),
      };
    } else if (operation === PROVIDER_OPERATION.CHANGE_PAYMENT_METHOD) {
      const paymentMethod = stringValue(payload.paymentMethod);
      if (paymentMethod !== "credit_card" && paymentMethod !== "pix") {
        throw new Error("Operação de método de pagamento da Cakto inválida");
      }
      let alreadyApplied = false;
      if (subscription.providerSyncAttemptCount > 1) {
        const provider =
          await this.caktoGateway.retrieveSubscription(providerSubscriptionId);
        alreadyApplied = provider.paymentMethod === paymentMethod;
      }
      if (!alreadyApplied) {
        await this.caktoGateway.changePaymentMethod(
          providerSubscriptionId,
          paymentMethod,
        );
      }
      mutation = {
        status: subscription.status,
        paymentMethod,
      };
    } else if (operation === PROVIDER_OPERATION.CANCEL_SUBSCRIPTION) {
      const accessEndsAt = dateValue(payload.accessEndsAt);
      const canceledAt = dateValue(payload.canceledAt);
      if (!accessEndsAt || !canceledAt) {
        throw new Error("Operação de cancelamento da Cakto inválida");
      }
      await this.caktoGateway.cancelSubscription(providerSubscriptionId);
      mutation =
        subscription.status === SubscriptionStatus.REFUNDED ||
        subscription.status === SubscriptionStatus.CANCELED
          ? {
              status: subscription.status,
              accessEndsAt: subscription.accessEndsAt,
              canceledAt: subscription.canceledAt,
            }
          : {
              status: SubscriptionStatus.CANCELED,
              accessEndsAt,
              canceledAt,
            };
    } else {
      throw new Error(`Operação pendente da Cakto desconhecida: ${operation}`);
    }

    const completed = await this.repository.completeProviderOperation({
      subscriptionId: subscription.id,
      operation,
      mutation,
    });
    if (!completed) {
      throw new Error(
        `Operação ${operation} aplicada na Cakto, mas não finalizada localmente`,
      );
    }
  }

  private async recoverProviderOperation(
    subscription: UserSubscription,
    error: unknown,
  ): Promise<"deferred" | "manualReview"> {
    const operation = subscription.pendingProviderOperation;
    if (!operation) return "manualReview";
    const manualReview =
      subscription.providerSyncAttemptCount >= CAKTO_PROVIDER_SYNC_MAX_ATTEMPTS;
    const backoffMinutes = Math.min(
      360,
      2 ** Math.max(0, subscription.providerSyncAttemptCount - 1),
    );
    const message = this.safeErrorMessage(error);
    await this.repository.rescheduleProviderOperation({
      subscriptionId: subscription.id,
      operation,
      nextAttemptAt: manualReview
        ? null
        : addMinutes(new Date(), backoffMinutes),
      error: message,
    });
    this.logger.error(
      `Falha ao sincronizar operação Cakto subscription=${subscription.id} operation=${operation} tentativa=${subscription.providerSyncAttemptCount}: ${message}`,
    );
    return manualReview ? "manualReview" : "deferred";
  }

  private billingPlanValue(value: unknown): BillingPlan | null {
    const normalized = stringValue(value);
    return normalized &&
      Object.values(BillingPlan).includes(normalized as BillingPlan)
      ? (normalized as BillingPlan)
      : null;
  }

  private billingIntervalValue(value: unknown): BillingInterval | null {
    const normalized = stringValue(value);
    return normalized &&
      Object.values(BillingInterval).includes(normalized as BillingInterval)
      ? (normalized as BillingInterval)
      : null;
  }

  private async processClaimedWebhookEvent(
    event: CaktoWebhookEvent,
  ): Promise<string | null> {
    const storedPayload = recordValue(event.payload);
    const data = recordValue(storedPayload?.data);
    if (!data) {
      throw new Error(`Payload persistido inválido para ${event.externalEventKey}`);
    }
    const eventType = event.eventType;
    if (!ACCESS_EVENTS.has(eventType)) return null;

    const causalData = await this.hydrateProviderCausalData(eventType, data);
    const orderId = stringValue(causalData.id);
    const subscriptionId = this.subscriptionId(eventType, causalData);
    const customer = recordValue(causalData.customer);
    const checkoutReference = stringValue(causalData.sck);
    const identifiers = {
      checkoutReference,
      caktoSubscriptionId: subscriptionId,
      customerEmail:
        checkoutReference || subscriptionId
          ? null
          : stringValue(customer?.email),
    };
    const candidates =
      await this.repository.findWebhookSubscriptionCandidates(identifiers);
    const matched = this.resolveWebhookSubscription(candidates, identifiers);
    if (!matched) {
      await this.processUnmatchedWebhook({
        eventType,
        externalEventKey: event.externalEventKey,
        orderId,
        subscriptionId,
        checkoutReference,
        data: causalData,
        customer,
      });
      return null;
    }

    await this.operationLock.runExclusive(matched.userId, async () => {
      const currentCandidates =
        await this.repository.findWebhookSubscriptionCandidates(identifiers);
      const current = this.resolveWebhookSubscription(
        currentCandidates,
        identifiers,
      );
      if (!current || current.userId !== matched.userId) {
        throw new CaktoWebhookIdentityConflictError(
          `Vínculo do webhook Cakto mudou durante o processamento event=${event.externalEventKey}`,
        );
      }

      const mutation = this.webhookMutation(eventType, causalData, {
        accessEndsAt: current.accessEndsAt,
        billingInterval: current.billingInterval,
        caktoLastOrderId: current.caktoLastOrderId,
        canceledAt: current.canceledAt,
        lastPaymentAt: current.lastPaymentAt,
        trialEndsAt: current.trialEndsAt,
        status: current.status,
      });
      const paidAt = dateValue(causalData.paidAt, causalData.paid_at);
      await this.adoptTermsOnPurchase(current, eventType, mutation, paidAt);
      const purchase = META_CONVERSIONS_ENABLED() && orderId && paidAt &&
        ["purchase_approved", "subscription_renewed"].includes(eventType)
        ? { orderId, paidAt, plan: mutation.plan ?? current.plan,
            amount: metaAmount(causalData.amount ?? causalData.total_amount) }
        : undefined;
      if (purchase) await this.repository.applyWebhookMutation(current.id, mutation, purchase);
      else await this.repository.applyWebhookMutation(current.id, mutation);
      if (eventType === "refund" || eventType === "chargeback") {
        await this.repository.markOrphanFromTerminalWebhook({
          orderId,
          caktoSubscriptionId: subscriptionId,
          status:
            eventType === "chargeback"
              ? CaktoOrphanPaymentStatus.CHARGEBACK
              : CaktoOrphanPaymentStatus.REFUNDED,
          occurredAt: this.terminalEventOccurredAt(eventType, causalData),
        });
      }
    });
    return matched.userId;
  }

  private resolveWebhookSubscription(
    candidates: WebhookSubscriptionCandidates,
    identifiers: {
      checkoutReference?: string | null;
      caktoSubscriptionId?: string | null;
      customerEmail?: string | null;
    },
  ): UserSubscription | null {
    const strongMatches = [
      candidates.byCaktoSubscriptionId,
      candidates.byCheckoutReference,
    ].filter((candidate): candidate is UserSubscription => Boolean(candidate));
    if (new Set(strongMatches.map((candidate) => candidate.id)).size > 1) {
      throw new CaktoWebhookIdentityConflictError(
        "Identificadores fortes do webhook Cakto apontam para assinaturas diferentes",
      );
    }
    if (strongMatches[0]) return strongMatches[0];
    if (identifiers.caktoSubscriptionId || identifiers.checkoutReference) {
      return null;
    }
    if (candidates.byCustomerEmail.length > 1) {
      throw new CaktoWebhookIdentityConflictError(
        "E-mail do webhook Cakto corresponde a mais de uma assinatura",
      );
    }
    return candidates.byCustomerEmail[0] ?? null;
  }

  private async processUnmatchedWebhook(input: {
    eventType: string;
    externalEventKey: string;
    orderId: string | null;
    subscriptionId: string | null;
    checkoutReference: string | null;
    data: Record<string, unknown>;
    customer: Record<string, unknown> | null;
  }): Promise<void> {
    if (input.eventType === "refund" || input.eventType === "chargeback") {
      await this.repository.markOrphanFromTerminalWebhook({
        orderId: input.orderId,
        caktoSubscriptionId: input.subscriptionId,
        status:
          input.eventType === "chargeback"
            ? CaktoOrphanPaymentStatus.CHARGEBACK
            : CaktoOrphanPaymentStatus.REFUNDED,
        occurredAt: this.terminalEventOccurredAt(
          input.eventType,
          input.data,
        ),
      });
      return;
    }

    if (!REFUNDABLE_ORPHAN_EVENTS.has(input.eventType)) {
      this.logger.warn(
        `Evento Cakto sem vínculo ignorado event=${input.eventType} order=${input.orderId ?? "-"}`,
      );
      return;
    }
    if (!input.orderId) {
      throw new BadRequestException(
        "Pagamento Cakto sem orderId não pode ser reconciliado nem estornado",
      );
    }

    const offer = recordValue(input.data.offer);
    const paymentMethodValue =
      input.data.paymentMethod ?? input.data.payment_method;
    const paymentMethodRecord = recordValue(paymentMethodValue);
    const orphan = await this.repository.upsertOrphanPayment({
      orderId: input.orderId,
      webhookEventKey: input.externalEventKey,
      eventType: input.eventType,
      caktoSubscriptionId: input.subscriptionId,
      checkoutReference: input.checkoutReference,
      customerName: stringValue(input.customer?.name),
      customerEmail: stringValue(input.customer?.email),
      offerId: stringValue(input.data.offer) ?? stringValue(offer?.id),
      amount:
        stringValue(input.data.amount) ??
        stringValue(input.data.total_amount) ??
        stringValue(offer?.price),
      paymentMethod:
        stringValue(paymentMethodValue) ??
        stringValue(paymentMethodRecord?.type) ??
        stringValue(paymentMethodRecord?.name),
      paidAt: dateValue(input.data.paidAt, input.data.paid_at),
      refundEligibleAt: addMinutes(new Date(), this.orphanRefundGraceMinutes()),
    });
    this.logger.warn(
      `Pagamento Cakto órfão registrado order=${orphan.orderId} refundEligibleAt=${orphan.refundEligibleAt.toISOString()}`,
    );
  }

  private async processOrphanRefund(
    orphan: CaktoOrphanPayment,
  ): Promise<"resolved" | "refund_requested" | "already_refunded"> {
    const localBeforeProvider = await this.findSubscriptionForOrphan(orphan);
    if (
      localBeforeProvider &&
      (await this.resolveOrphanToSubscription(orphan, localBeforeProvider))
    ) {
      return "resolved";
    }

    const order = await this.caktoGateway.retrieveOrder(orphan.orderId);
    const paidAt = dateValue(order.paidAt);
    const providerDetails = {
      providerOrderStatus: order.status,
      ...(order.subscriptionId
        ? { caktoSubscriptionId: order.subscriptionId }
        : {}),
      ...(order.checkoutReference
        ? { checkoutReference: order.checkoutReference }
        : {}),
      ...(order.customerName ? { customerName: order.customerName } : {}),
      ...(order.customerEmail ? { customerEmail: order.customerEmail } : {}),
      ...(order.offerId ? { offerId: order.offerId } : {}),
      ...(order.amount ? { amount: order.amount } : {}),
      ...(order.paymentMethod ? { paymentMethod: order.paymentMethod } : {}),
      ...(paidAt ? { paidAt } : {}),
    };
    await this.repository.updateOrphanProviderDetails(orphan.id, providerDetails);

    const refreshedOrphan: CaktoOrphanPayment = {
      ...orphan,
      ...providerDetails,
    };
    const localAfterProvider = await this.findSubscriptionForOrphan(refreshedOrphan);
    if (
      localAfterProvider &&
      (await this.resolveOrphanToSubscription(refreshedOrphan, localAfterProvider))
    ) {
      return "resolved";
    }

    const providerStatus = order.status.trim().toLowerCase();
    if (providerStatus === "refunded") {
      const refundedAt = dateValue(order.refundedAt, order.updatedAt);
      if (!refundedAt) {
        throw new CaktoWebhookCausalityError(
          `Pedido Cakto ${orphan.orderId} reembolsado sem timestamp do provedor`,
        );
      }
      await this.repository.markOrphanRefunded(
        orphan.id,
        refundedAt,
      );
      return "already_refunded";
    }
    if (providerStatus === "refund_requested") {
      await this.repository.markOrphanRefundRequested(orphan.id, new Date());
      return "refund_requested";
    }
    if (providerStatus === "chargeback" || providerStatus === "chargedback") {
      const chargedbackAt = dateValue(order.chargedbackAt, order.updatedAt);
      if (!chargedbackAt) {
        throw new CaktoWebhookCausalityError(
          `Pedido Cakto ${orphan.orderId} em chargeback sem timestamp do provedor`,
        );
      }
      await this.repository.markOrphanFromTerminalWebhook({
        orderId: orphan.orderId,
        status: CaktoOrphanPaymentStatus.CHARGEBACK,
        occurredAt: chargedbackAt,
      });
      return "already_refunded";
    }
    if (providerStatus !== "paid" && providerStatus !== "approved") {
      throw new Error(
        `Pedido Cakto ${orphan.orderId} está com status ${order.status}; revisão adiada`,
      );
    }

    const subscriptionId = order.subscriptionId ?? orphan.caktoSubscriptionId;
    if (subscriptionId && !orphan.recurrenceCanceledAt) {
      await this.caktoGateway.cancelSubscription(subscriptionId);
      await this.repository.markOrphanRecurrenceCanceled(orphan.id, new Date());
    }
    await this.caktoGateway.refundOrder(orphan.orderId);
    await this.repository.markOrphanRefundRequested(orphan.id, new Date());
    return "refund_requested";
  }

  private async findSubscriptionForOrphan(orphan: {
    checkoutReference: string | null;
    caktoSubscriptionId: string | null;
    customerEmail: string | null;
  }) {
    const identifiers = {
      checkoutReference: orphan.checkoutReference,
      caktoSubscriptionId: orphan.caktoSubscriptionId,
      customerEmail:
        orphan.checkoutReference || orphan.caktoSubscriptionId
          ? null
          : orphan.customerEmail,
    };
    const candidates =
      await this.repository.findWebhookSubscriptionCandidates(identifiers);
    return this.resolveWebhookSubscription(candidates, identifiers);
  }

  private async resolveOrphanToSubscription(
    orphan: CaktoOrphanPayment,
    subscription: UserSubscription,
  ): Promise<boolean> {
    const rawPayload = await this.repository.findWebhookPayload(orphan.webhookEventKey);
    const payload = recordValue(rawPayload);
    const data = recordValue(payload?.data);
    if (!data) {
      throw new Error(
        `Payload do webhook ${orphan.webhookEventKey} não está disponível para reconciliação`,
      );
    }
    const causalData = await this.hydrateProviderCausalData(
      orphan.eventType,
      data,
    );
    const mutation = this.webhookMutation(orphan.eventType, causalData, {
      accessEndsAt: subscription.accessEndsAt,
      billingInterval: subscription.billingInterval,
      caktoLastOrderId: subscription.caktoLastOrderId,
      canceledAt: subscription.canceledAt,
      lastPaymentAt: subscription.lastPaymentAt,
      trialEndsAt: subscription.trialEndsAt,
      status: subscription.status,
    });
    if (mutation.status !== SubscriptionStatus.ACTIVE) return false;
    await this.adoptTermsOnPurchase(
      subscription,
      orphan.eventType,
      mutation,
      dateValue(causalData.paidAt, causalData.paid_at),
    );
    const resolved = await this.repository.resolveOrphanPayment({
      orphanId: orphan.id,
      subscriptionId: subscription.id,
      mutation,
      resolvedAt: new Date(),
    });
    if (resolved) {
      await this.reconcileMarketplaceAccessBestEffort(
        subscription.userId,
        `orphan=${orphan.id}`,
      );
      this.logger.log(
        `Pagamento Cakto reconciliado antes do estorno order=${orphan.orderId} subscription=${subscription.id}`,
      );
    }
    return resolved;
  }

  /**
   * Um contrato legado só passa para os termos v2 numa compra nova ou troca de plano/periodicidade depois da
   * ativação persistida; renovação igual nunca migra. Ver termsAfterPurchase.
   */
  private async adoptTermsOnPurchase(
    current: Pick<UserSubscription, "pricingTermsVersion" | "plan" | "billingInterval">,
    eventType: string,
    mutation: CaktoSubscriptionMutation,
    paidAt: Date | null,
  ): Promise<void> {
    if (mutation.status !== SubscriptionStatus.ACTIVE || !paidAt) return;
    const configuration = await this.repository.getBillingConfiguration();
    const adoptedTerms = termsAfterPurchase({
      currentTerms: current.pricingTermsVersion,
      plansV2ActivatedAt: configuration?.plansV2ActivatedAt,
      paidAt,
      eventType,
      currentPlan: current.plan,
      currentInterval: current.billingInterval,
      nextPlan: mutation.plan,
      nextInterval: mutation.billingInterval,
    });
    if (adoptedTerms) mutation.pricingTermsVersion = adoptedTerms;
  }

  private async reconcileMarketplaceAccessBestEffort(
    userId: string,
    context: string,
  ): Promise<void> {
    try {
      await this.reconcileMarketplaceAccess(userId);
    } catch (error: unknown) {
      this.logger.warn(
        `Reconciliação de marketplaces adiada ${context} user=${userId}: ${this.safeErrorMessage(error)}`,
      );
    }
  }

  private autoRefundOrphansEnabled(): boolean {
    const rawValue = process.env[AUTO_REFUND_ORPHANS_ENV]?.trim().toLowerCase();
    if (!rawValue || rawValue === "false") return false;
    if (rawValue === "true") return true;
    throw new Error(`${AUTO_REFUND_ORPHANS_ENV} deve ser true ou false`);
  }

  private orphanRefundGraceMinutes(): number {
    const rawValue = process.env[ORPHAN_REFUND_GRACE_ENV]?.trim();
    if (!rawValue) return CAKTO_ORPHAN_REFUND_GRACE_MINUTES;
    const parsed = Number(rawValue);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 1_440) {
      throw new Error(`${ORPHAN_REFUND_GRACE_ENV} deve ser um inteiro entre 1 e 1440`);
    }
    return parsed;
  }

  private safeErrorMessage(error: unknown): string {
    const message = error instanceof Error ? error.message : "Falha desconhecida";
    return message.slice(0, 1_000);
  }

  private async manualAccessTarget(userId: string): Promise<ManualAccessTargetRecord> {
    const target = await this.repository.findManualAccessTarget(userId);
    if (!target) throw new NotFoundException("Assinatura não encontrada");
    if (target.user.role === SystemRole.ADMIN) {
      throw new ConflictException("Não é possível conceder cortesia a um administrador.");
    }
    if (
      target.user.memberOf?.isActive &&
      target.user.memberOf.deletedAt === null
    ) {
      throw new ConflictException(
        "Membros herdam a assinatura da equipe. Conceda a cortesia ao dono da conta.",
      );
    }
    return target;
  }

  private assertManualAccessDoesNotOverlapCakto(
    target: ManualAccessTargetRecord,
  ): void {
    if (
      target.caktoSubscriptionId &&
      (target.status === SubscriptionStatus.ACTIVE ||
        target.status === SubscriptionStatus.PAST_DUE)
    ) {
      throw new ConflictException(
        "Cancele a recorrência Cakto ativa antes de conceder uma cortesia.",
      );
    }
  }

  private normalizeManualAccessInput(
    input: BillingManualAccessInput,
    now: Date,
  ): { endsAt: Date | null; reason: string } {
    const reason = this.normalizeManualAccessReason(input.reason);
    if (input.mode === "PERMANENT") {
      if (input.endsAt !== undefined && input.endsAt !== null) {
        throw new BadRequestException(
          "Cortesia permanente não deve informar data de término.",
        );
      }
      return { endsAt: null, reason };
    }
    if (input.mode !== "FIXED" || !(input.endsAt instanceof Date)) {
      throw new BadRequestException("Informe uma data de término para a cortesia.");
    }
    if (
      !Number.isFinite(input.endsAt.getTime()) ||
      input.endsAt.getTime() <= now.getTime()
    ) {
      throw new BadRequestException("A data de término deve estar no futuro.");
    }
    return { endsAt: input.endsAt, reason };
  }

  private normalizeManualAccessReason(value: string): string {
    const reason = typeof value === "string" ? value.trim() : "";
    if (reason.length < 3 || reason.length > 500) {
      throw new BadRequestException("O motivo deve ter entre 3 e 500 caracteres.");
    }
    return reason;
  }

  private isManualAccessActive(
    manualAccess: BillingManualAccess | null | undefined,
    now: Date,
  ): manualAccess is BillingManualAccess {
    return Boolean(
      manualAccess &&
        !manualAccess.revokedAt &&
        (!manualAccess.endsAt || manualAccess.endsAt.getTime() > now.getTime()),
    );
  }

  private manualAccessSummary(
    manualAccess: BillingManualAccess | null | undefined,
    now: Date,
  ): BillingManualAccessSummary | null {
    if (!this.isManualAccessActive(manualAccess, now)) return null;
    return {
      plan: manualAccess.plan,
      grantedAt: manualAccess.grantedAt,
      endsAt: manualAccess.endsAt,
      permanent: manualAccess.endsAt === null,
    };
  }

  private adminManualAccess(
    manualAccess: BillingManualAccess,
    now: Date,
  ): AdminBillingManualAccess {
    return {
      plan: manualAccess.plan,
      grantedAt: manualAccess.grantedAt,
      endsAt: manualAccess.endsAt,
      permanent: manualAccess.endsAt === null,
      reason: manualAccess.reason,
      active: this.isManualAccessActive(manualAccess, now),
      revokedAt: manualAccess.revokedAt,
      revokeReason: manualAccess.revokeReason,
    };
  }

  private checkoutUrlForSelection(
    plan: BillingPlan,
    billingInterval: BillingInterval,
  ): string | null {
    const key =
      billingInterval === BillingInterval.ANNUAL
        ? `CAKTO_CHECKOUT_${plan}_ANNUAL_URL`
        : `CAKTO_CHECKOUT_${plan}_URL`;
    return process.env[key]?.trim() || null;
  }

  private plansV2ActivationRequested(): boolean {
    const rawValue = process.env[PLANS_V2_ACTIVATION_ENV]?.trim().toLowerCase();
    if (!rawValue || rawValue === "false") return false;
    if (rawValue === "true") return true;
    throw new Error(`${PLANS_V2_ACTIVATION_ENV} deve ser true ou false`);
  }

  private paidModeActivationRequested(): boolean {
    const rawValue = process.env[PAID_MODE_ACTIVATION_ENV]?.trim().toLowerCase();
    if (!rawValue || rawValue === "false") return false;
    if (rawValue === "true") return true;
    throw new Error(`${PAID_MODE_ACTIVATION_ENV} deve ser true ou false`);
  }

  private refreshPaidModeState(force = false): Promise<Date | null> {
    if (this.paidModeActivatedAt && this.plansV2ActivatedAt) {
      return Promise.resolve(this.paidModeActivatedAt);
    }
    if (
      !force &&
      this.billingModeLoadedAt > 0 &&
      Date.now() - this.billingModeLoadedAt < BILLING_MODE_REFRESH_INTERVAL_MS
    ) {
      return Promise.resolve(this.paidModeActivatedAt);
    }
    if (this.billingModeRefresh) return this.billingModeRefresh;

    this.billingModeRefresh = this.loadPaidModeState().finally(() => {
      this.billingModeRefresh = null;
    });
    return this.billingModeRefresh;
  }

  private async loadPaidModeState(): Promise<Date | null> {
    const configuration = await this.repository.getBillingConfiguration();
    this.paidModeActivatedAt = configuration?.paidModeActivatedAt ?? null;
    this.plansV2ActivatedAt = configuration?.plansV2ActivatedAt ?? null;
    this.billingModeLoadedAt = Date.now();
    return this.paidModeActivatedAt;
  }

  private offerIdForSelection(
    plan: BillingPlan,
    billingInterval: BillingInterval,
  ): string | null {
    const key =
      billingInterval === BillingInterval.ANNUAL
        ? `CAKTO_OFFER_${plan}_ANNUAL_ID`
        : `CAKTO_OFFER_${plan}_ID`;
    return process.env[key]?.trim() || null;
  }

  private caktoPhone(value: string | null): string | null {
    if (!value) return null;
    const digits = value.replace(/\D/g, "");
    if (digits.length === 11) return `55${digits}`;
    return digits.length >= 12 ? digits : null;
  }

  private validateWebhookSecret(received: string): void {
    const expected = process.env.CAKTO_WEBHOOK_SECRET?.trim();
    if (!expected) throw new UnauthorizedException("Webhook Cakto não configurado");
    const receivedBuffer = Buffer.from(received ?? "", "utf8");
    const expectedBuffer = Buffer.from(expected, "utf8");
    if (
      receivedBuffer.length !== expectedBuffer.length ||
      !timingSafeEqual(receivedBuffer, expectedBuffer)
    ) {
      throw new UnauthorizedException("Secret do webhook Cakto inválido");
    }
  }

  private async hydrateProviderCausalData(
    eventType: string,
    data: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    if (!PROVIDER_CAUSAL_EVENTS.has(eventType)) return data;
    if (
      TERMINAL_ACCESS_EVENTS.has(eventType)
        ? this.terminalEventTimestamp(eventType, data)
        : dateValue(data.paidAt, data.paid_at)
    ) {
      return data;
    }

    if (
      eventType === "purchase_approved" ||
      eventType === "subscription_renewed" ||
      eventType === "refund" ||
      eventType === "chargeback"
    ) {
      const orderId = stringValue(data.id);
      if (!orderId) {
        throw new CaktoWebhookCausalityError(
          `Evento Cakto ${eventType} sem orderId causal`,
        );
      }
      const order = await this.caktoGateway.retrieveOrder(orderId);
      const hydrated = {
        ...data,
        ...(order.paidAt ? { paidAt: order.paidAt } : {}),
        ...(order.refundedAt ? { refundedAt: order.refundedAt } : {}),
        ...(order.chargedbackAt
          ? { chargedbackAt: order.chargedbackAt }
          : {}),
        ...(order.canceledAt ? { canceledAt: order.canceledAt } : {}),
        ...(order.updatedAt ? { updatedAt: order.updatedAt } : {}),
        ...(!stringValue(data.subscription) && order.subscriptionId
          ? { subscription: order.subscriptionId }
          : {}),
      };
      if (TERMINAL_ACCESS_EVENTS.has(eventType)) {
        this.terminalEventOccurredAt(eventType, hydrated);
      } else if (!dateValue(hydrated.paidAt)) {
        throw new CaktoWebhookCausalityError(
          `Evento Cakto ${eventType} sem paidAt confirmado pelo provedor`,
        );
      }
      return hydrated;
    }

    const subscriptionId = this.subscriptionId(eventType, data);
    if (!subscriptionId) {
      throw new CaktoWebhookCausalityError(
        "Cancelamento Cakto sem subscriptionId",
      );
    }
    const subscription =
      await this.caktoGateway.retrieveSubscription(subscriptionId);
    const hydrated = {
      ...data,
      ...(subscription.canceledAt
        ? { canceledAt: subscription.canceledAt }
        : {}),
      ...(subscription.updatedAt ? { updatedAt: subscription.updatedAt } : {}),
    };
    this.terminalEventOccurredAt(eventType, hydrated);
    return hydrated;
  }

  private terminalEventTimestamp(
    eventType: string,
    data: Record<string, unknown>,
  ): Date | null {
    if (eventType === "refund") {
      return dateValue(
        data.refundedAt,
        data.refunded_at,
        data.updatedAt,
        data.updated_at,
      );
    }
    if (eventType === "chargeback") {
      return dateValue(
        data.chargedbackAt,
        data.chargebackAt,
        data.chargeback_at,
        data.updatedAt,
        data.updated_at,
      );
    }
    if (eventType === "subscription_canceled") {
      return dateValue(
        data.canceledAt,
        data.canceled_at,
        data.updatedAt,
        data.updated_at,
      );
    }
    return null;
  }

  private terminalEventOccurredAt(
    eventType: string,
    data: Record<string, unknown>,
  ): Date {
    const occurredAt = this.terminalEventTimestamp(eventType, data);
    if (occurredAt) return occurredAt;
    throw new CaktoWebhookCausalityError(
      `Evento terminal Cakto ${eventType} sem timestamp do provedor`,
    );
  }

  private externalEventKey(eventType: string, data: Record<string, unknown>): string {
    const identity = [
      eventType,
      stringValue(data.id),
      this.subscriptionId(eventType, data),
      stringValue(data.subscription_period),
      stringValue(data.status),
    ].filter(Boolean);
    if (identity.length >= 2) return identity.join(":").slice(0, 255);
    return `${eventType}:${createHash("sha256").update(JSON.stringify(data)).digest("hex")}`;
  }

  private subscriptionId(eventType: string, data: Record<string, unknown>): string | null {
    const subscription = data.subscription;
    const nestedId = stringValue(recordValue(subscription)?.id);
    return (
      stringValue(subscription) ||
      nestedId ||
      (eventType.startsWith("subscription_") ? stringValue(data.id) : null)
    );
  }

  private webhookMutation(
    eventType: string,
    data: Record<string, unknown>,
    current: {
      accessEndsAt: Date | null;
      billingInterval: BillingInterval;
      caktoLastOrderId: string | null;
      canceledAt: Date | null;
      lastPaymentAt: Date | null;
      trialEndsAt: Date;
      status: SubscriptionStatus;
    },
  ): CaktoSubscriptionMutation {
    const customer = recordValue(data.customer);
    const offer = recordValue(data.offer);
    const providerPaidAt = dateValue(data.paidAt, data.paid_at);
    const subscriptionId = this.subscriptionId(eventType, data);
    const customerEmail = stringValue(customer?.email);
    const orderId = stringValue(data.id);
    const paymentMethod =
      stringValue(data.paymentMethod) ?? stringValue(data.payment_method);
    const selection = this.selectionForOffer(stringValue(offer?.id));
    const billingInterval = selection?.billingInterval ?? current.billingInterval;
    const common: Omit<CaktoSubscriptionMutation, "status"> = {
      ...(subscriptionId ? { caktoSubscriptionId: subscriptionId } : {}),
      ...(customerEmail ? { caktoCustomerEmail: customerEmail } : {}),
      ...(paymentMethod ? { paymentMethod } : {}),
      ...(selection
        ? {
            plan: selection.plan,
            billingInterval: selection.billingInterval,
          }
        : {}),
    };

    if (["purchase_approved", "subscription_renewed"].includes(eventType)) {
      if (!providerPaidAt) {
        throw new CaktoWebhookCausalityError(
          `Evento Cakto ${eventType} sem paidAt do provedor`,
        );
      }
      const paidAt = providerPaidAt;
      const providerSubscription = recordValue(data.subscription);
      // O due_date do pedido é o vencimento do ciclo pago, não do próximo ciclo.
      const providerAccessEnd = dateValue(
        providerSubscription?.next_payment_date,
        data.next_payment_date,
        data.nextPaymentDate,
      );
      const fallbackAccessEnd = this.fallbackAccessEnd(paidAt, billingInterval);
      // A Cakto pode repetir a data do ciclo pago na renovação. Um pagamento
      // confirmado nunca concede menos que um ciclo completo a partir de paidAt.
      const calculatedAccessEnd =
        providerAccessEnd &&
        providerAccessEnd.getTime() > fallbackAccessEnd.getTime()
          ? providerAccessEnd
          : fallbackAccessEnd;
      const accessEndsAt =
        current.accessEndsAt &&
        current.accessEndsAt.getTime() > calculatedAccessEnd.getTime()
          ? current.accessEndsAt
          : calculatedAccessEnd;
      const lastPaymentAt =
        current.lastPaymentAt && current.lastPaymentAt.getTime() > paidAt.getTime()
          ? current.lastPaymentAt
          : paidAt;

      const terminalSubscription =
        current.status === SubscriptionStatus.CANCELED ||
        current.status === SubscriptionStatus.REFUNDED;
      const approvedAfterTerminalState = Boolean(
        eventType === "purchase_approved" &&
          providerPaidAt &&
          current.canceledAt &&
          providerPaidAt.getTime() > current.canceledAt.getTime(),
      );
      if (
        terminalSubscription &&
        (eventType === "subscription_renewed" || !approvedAfterTerminalState)
      ) {
        return {
          status: current.status,
          accessEndsAt: current.accessEndsAt,
        };
      }
      return {
        ...common,
        ...(orderId ? { caktoLastOrderId: orderId } : {}),
        status: SubscriptionStatus.ACTIVE,
        lastPaymentAt,
        accessEndsAt,
        canceledAt: null,
      };
    }

    if (eventType === "purchase_refused") {
      const now = new Date();
      if (
        current.status === SubscriptionStatus.TRIALING &&
        current.trialEndsAt.getTime() > now.getTime()
      ) {
        return { ...common, status: SubscriptionStatus.TRIALING };
      }
      if (current.accessEndsAt && current.accessEndsAt.getTime() > now.getTime()) {
        return { ...common, status: SubscriptionStatus.ACTIVE };
      }
      return { ...common, status: SubscriptionStatus.PAST_DUE, accessEndsAt: now };
    }

    if (eventType === "subscription_renewal_refused") {
      const now = new Date();
      if (current.accessEndsAt && current.accessEndsAt.getTime() > now.getTime()) {
        return { ...common, status: SubscriptionStatus.ACTIVE };
      }
      return {
        ...common,
        status: SubscriptionStatus.PAST_DUE,
        accessEndsAt: now,
      };
    }

    if (eventType === "subscription_canceled") {
      const canceledAt = this.terminalEventOccurredAt(eventType, data);
      if (
        current.lastPaymentAt &&
        canceledAt.getTime() < current.lastPaymentAt.getTime()
      ) {
        return {
          status: current.status,
          accessEndsAt: current.accessEndsAt,
          canceledAt: current.canceledAt,
        };
      }
      return {
        ...common,
        status: SubscriptionStatus.CANCELED,
        accessEndsAt: current.accessEndsAt ?? canceledAt,
        canceledAt,
      };
    }

    const terminalAt = this.terminalEventOccurredAt(eventType, data);
    const belongsToOlderOrder = Boolean(
      orderId &&
        current.caktoLastOrderId &&
        orderId !== current.caktoLastOrderId,
    );
    const predatesLatestPayment = Boolean(
      current.lastPaymentAt &&
        terminalAt.getTime() < current.lastPaymentAt.getTime(),
    );
    if (belongsToOlderOrder || predatesLatestPayment) {
      return {
        status: current.status,
        accessEndsAt: current.accessEndsAt,
        canceledAt: current.canceledAt,
      };
    }
    return {
      ...common,
      status: SubscriptionStatus.REFUNDED,
      accessEndsAt: terminalAt,
      canceledAt: terminalAt,
    };
  }

  private fallbackAccessEnd(paidAt: Date, billingInterval: BillingInterval): Date {
    if (billingInterval === BillingInterval.ANNUAL) {
      const accessEnd = new Date(paidAt);
      accessEnd.setUTCFullYear(paidAt.getUTCFullYear() + 1);
      if (accessEnd.getUTCMonth() !== paidAt.getUTCMonth()) {
        accessEnd.setUTCDate(0); // 29 de fevereiro vira 28 no ano seguinte.
      }
      return accessEnd;
    }
    return new Date(paidAt.getTime() + BILLING_MONTHLY_RENEWAL_DAYS * BILLING_DAY_MS);
  }

  private selectionForOffer(
    offerId: string | null,
  ): { plan: BillingPlan; billingInterval: BillingInterval } | undefined {
    if (!offerId) return undefined;
    for (const plan of Object.values(BillingPlan)) {
      for (const billingInterval of Object.values(BillingInterval)) {
        if (this.offerIdForSelection(plan, billingInterval) === offerId) {
          return { plan, billingInterval };
        }
      }
    }
    return undefined;
  }
}
