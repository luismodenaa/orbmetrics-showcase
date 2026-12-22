import {
  BadRequestException,
  HttpException,
  Injectable,
  Logger,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { InjectQueue } from "@nestjs/bullmq";
import { Queue } from "bullmq";
import { Marketplace } from "@prisma/client";
import {
  CacheService,
  MarketplaceAccountRepository,
  MarketplaceAuditLogService,
  SYNC_QUEUES,
} from "@orbmetrics/core";
import { createHash, randomUUID } from "crypto";
import { verifyShopeePushAuthorization } from "./shopee-push-signature";

const ML_ALLOWED_IPS = new Set([
  "54.88.218.97",
  "18.215.140.160",
  "18.213.114.129",
  "18.206.34.84",
  "35.236.253.169",
  "35.245.91.34",
  "35.245.20.104",
  "35.186.182.146",
]);

const ML_WEBHOOK_RATE_LIMIT_WINDOW_SECONDS = 60;
const ML_WEBHOOK_RATE_LIMIT_MAX_PER_IP = 1_200;
const ML_WEBHOOK_RATE_LIMIT_MAX_GLOBAL = 1_200;
const ML_WEBHOOK_DEDUP_TTL_SECONDS = 60 * 60 * 24;
// `public_offers` pode disparar milhares de eventos de item para a mesma
// promoção. O reconcile por conta roda ao fim da janela para ler o estado atual.
const ML_PUBLIC_OFFERS_COALESCE_TTL_SECONDS = 5 * 60;
const SHOPEE_VERIFICATION_CODE = "0";
const SHOPEE_VERIFICATION_INFO =
  "This is a Verification message.Please respond in the certain format.";

type SupportedMlTopic =
  | "orders_v2"
  | "items"
  | "shipments"
  | "post_purchase"
  | "public_candidates"
  | "public_offers";

// Topicos oficiais ainda nao implementados:
// orders feedback, messages, price_suggestion, questions, stock-location,
// user-products families, catalog_item_competition_status, catalog_suggestions,
// fbm_stock_operations, flex-handshakes, vis_leads, payments,
// invoices, leads-credits.
type NormalizedMercadoLivreWebhook = {
  deliveryId: string;
  topic: string;
  resource: string;
  externalUserId: string;
  applicationId: string | null;
};

type NormalizedShopeeWebhook = {
  deliveryId: string;
  topic: "orders_v2" | "items";
  resource: string;
  externalUserId: string;
  code: string;
  timestamp: string;
};

type ShopeeAccountEvent = {
  deliveryId: string;
  event:
    | "authorization_granted"
    | "authorization_cancelled"
    | "authorization_expiring";
  externalUserIds: string[];
  code: string;
  timestamp: string;
};

type ParsedShopeeWebhook = {
  notifications: NormalizedShopeeWebhook[];
  accountEvent?: ShopeeAccountEvent;
  verificationPing?: boolean;
};

type NormalizedWebhookLogNotification = {
  deliveryId: string;
  externalUserId: string;
  topic?: string;
  resource?: string;
};

type WebhookNetworkInput = {
  requestIp?: string;
  socketRemoteAddress?: string;
  xForwardedForRaw?: unknown;
  xRealIpRaw?: unknown;
  cfConnectingIpRaw?: unknown;
};

type WebhookNetworkContext = {
  computedRequestIp: string;
  socketRemoteAddress: string;
  xForwardedForRaw: string | null;
  xRealIpRaw: string | null;
  cfConnectingIpRaw: string | null;
  allowlistMatched: boolean | null;
  ipMismatch: boolean;
};

type WebhookResponse =
  | { status: "queued" }
  | { status: "ignored"; reason: string; marketplace?: Marketplace };

/**
 * BullMQ proíbe `:` em IDs customizados. Mantemos IDs simples legíveis e
 * transformamos deliveries compostas (como as da Shopee) em um hash estável.
 */
export function buildWebhookJobId(deliveryId: string): string {
  const candidate = `webhook-${deliveryId}`;
  if (!candidate.includes(":")) return candidate;
  const digest = createHash("sha256").update(deliveryId).digest("hex");
  return `webhook-${digest}`;
}

function buildPublicOffersRefreshJobId(
  marketplaceAccountId: string,
  coalesceToken: string,
): string {
  const digest = createHash("sha256")
    .update(`${marketplaceAccountId}:${coalesceToken}`)
    .digest("hex");
  return `webhook-public-offers-${digest}`;
}

const ML_TOPIC_RESOURCE_PATTERNS: Record<SupportedMlTopic, RegExp> = {
  orders_v2: /^\/orders\/\d+$/,
  items: /^\/items\/[A-Z0-9-]+$/,
  shipments: /^\/shipments\/\d+$/,
  post_purchase: /^\/?post-purchase\/v1\/claims\/\d+(?:\/actions-history)?$/,
  public_candidates: /^\/seller-promotions\/candidates\/[A-Za-z0-9-]+$/,
  public_offers: /^\/seller-promotions\/offers\/[A-Za-z0-9-]+$/,
};

@Injectable()
export class WebhooksService {
  private readonly logger = new Logger(WebhooksService.name);

  constructor(
    @InjectQueue(SYNC_QUEUES.WEBHOOK_INGEST)
    private readonly marketplaceWebhookQueue: Queue,
    @InjectQueue(SYNC_QUEUES.PROMOTIONS_RECONCILE)
    private readonly promotionsRefreshQueue: Queue,
    private readonly marketplaceAccountRepository: MarketplaceAccountRepository,
    private readonly auditLogService: MarketplaceAuditLogService,
    private readonly cacheService: CacheService,
    @Optional()
    @InjectQueue(SYNC_QUEUES.WEBHOOK_MERCADO_LIVRE_INGEST)
    private readonly mercadoLivreWebhookQueue?: Queue,
    @Optional()
    @InjectQueue(SYNC_QUEUES.WEBHOOK_SHOPEE_INGEST)
    private readonly shopeeWebhookQueue?: Queue,
    @Optional()
    @InjectQueue(SYNC_QUEUES.WEBHOOK_PROMOTIONS_INGEST)
    private readonly promotionsWebhookQueue?: Queue,
  ) {}

  async handleIncomingWebhook(
    marketplaceParam: string,
    networkInput: WebhookNetworkInput,
    body: unknown,
    headers: Record<string, unknown>,
    rawBody?: Buffer,
  ): Promise<WebhookResponse> {
    const marketplace = this.resolveMarketplace(marketplaceParam);
    const networkContext = this.buildNetworkContext(networkInput, marketplace);

    if (marketplace === Marketplace.SHOPEE) {
      return this.handleShopeeWebhook(
        marketplace,
        networkContext,
        body,
        headers,
        rawBody,
      );
    }

    if (marketplace !== Marketplace.MERCADO_LIVRE) {
      this.logWebhookOutcome(
        "ignored",
        "marketplace_not_supported",
        marketplace,
        networkContext,
      );
      return {
        status: "ignored",
        marketplace,
        reason: "marketplace_not_supported",
      };
    }

    const webhookLogId = await this.auditLogService.recordWebhookReceivedSafe({
      marketplace,
      requestIp: networkContext.computedRequestIp,
      requestHeaders: this.buildAuditHeaders(headers, networkContext),
      requestBody: body,
      processingStatus: "received",
    });
    this.logWebhookOutcome("received", null, marketplace, networkContext);

    const rateLimited = await this.isSoftRateLimited(
      marketplace,
      networkContext.computedRequestIp,
    );
    if (rateLimited) {
      await this.auditLogService.updateWebhookStatusSafe(webhookLogId, {
        processingStatus: "ignored",
        processingError: "rate_limited",
      });
      this.logWebhookOutcome(
        "ignored",
        "rate_limited",
        marketplace,
        networkContext,
      );
      return { status: "ignored", reason: "rate_limited" };
    }

    if (networkContext.ipMismatch) {
      const mismatchCount = await this.incrementIpMismatchCounter(marketplace);
      this.logger.warn(
        JSON.stringify({
          msg: "webhook_source_ip_not_in_ml_allowlist",
          marketplace,
          ipMismatch: true,
          mismatchCount,
          computedRequestIp: networkContext.computedRequestIp,
          socketRemoteAddress: networkContext.socketRemoteAddress,
          xForwardedForRaw: networkContext.xForwardedForRaw,
          xRealIpRaw: networkContext.xRealIpRaw,
        }),
      );
    }

    try {
      const notification = this.parseMercadoLivreWebhook(body);
      await this.auditLogService.updateWebhookStatusSafe(webhookLogId, {
        topic: notification.topic,
        resource: notification.resource,
        externalUserId: notification.externalUserId,
      });

      const configuredApplicationId = (process.env.ML_CLIENT_ID ?? "").trim();
      if (
        configuredApplicationId &&
        notification.applicationId &&
        notification.applicationId !== configuredApplicationId
      ) {
        await this.auditLogService.updateWebhookStatusSafe(webhookLogId, {
          topic: notification.topic,
          resource: notification.resource,
          externalUserId: notification.externalUserId,
          processingStatus: "ignored",
          processingError: "application_id_mismatch",
        });
        this.logWebhookOutcome(
          "ignored",
          "application_id_mismatch",
          marketplace,
          networkContext,
          notification,
        );
        return { status: "ignored", reason: "application_id_mismatch" };
      }

      if (!this.isSupportedTopic(notification.topic)) {
        await this.auditLogService.updateWebhookStatusSafe(webhookLogId, {
          topic: notification.topic,
          resource: notification.resource,
          externalUserId: notification.externalUserId,
          processingStatus: "ignored",
          processingError: `unsupported_topic:${notification.topic}`,
        });
        this.logWebhookOutcome(
          "ignored",
          `unsupported_topic:${notification.topic}`,
          marketplace,
          networkContext,
          notification,
        );
        return {
          status: "ignored",
          reason: `unsupported_topic:${notification.topic}`,
        };
      }

      const accounts =
        await this.marketplaceAccountRepository.findAllByExternalId(
          notification.externalUserId,
          Marketplace.MERCADO_LIVRE,
        );
      const account = accounts.find((candidate) => candidate.isActive);

      if (!account) {
        const ignoredReason = accounts.some(
          (candidate) => candidate.billingSuspendedAt != null,
        )
          ? "billing_suspended"
          : "unknown_user";
        await this.auditLogService.updateWebhookStatusSafe(webhookLogId, {
          topic: notification.topic,
          resource: notification.resource,
          externalUserId: notification.externalUserId,
          processingStatus: "ignored",
          processingError: ignoredReason,
        });
        this.logWebhookOutcome(
          "ignored",
          ignoredReason,
          marketplace,
          networkContext,
          notification,
        );
        return { status: "ignored", reason: ignoredReason };
      }

      const dedupeKey = this.buildDedupeKey(notification.deliveryId);
      const dedupeToken = randomUUID();
      const acquired = await this.cacheService.setIfAbsentRaw(
        dedupeKey,
        dedupeToken,
        ML_WEBHOOK_DEDUP_TTL_SECONDS,
      );

      if (!acquired) {
        await this.auditLogService.updateWebhookStatusSafe(webhookLogId, {
          marketplaceAccountId: account.id,
          userId: account.userId,
          topic: notification.topic,
          resource: notification.resource,
          externalUserId: notification.externalUserId,
          processingStatus: "ignored",
          processingError: "duplicate_delivery",
        });
        this.logWebhookOutcome(
          "deduped",
          "duplicate_delivery",
          marketplace,
          networkContext,
          notification,
        );
        return { status: "ignored", reason: "duplicate_delivery" };
      }

      if (notification.topic === "public_offers") {
        return this.enqueueCoalescedPublicOffersRefresh({
          webhookLogId,
          marketplace,
          networkContext,
          notification,
          account,
          deliveryDedupeKey: dedupeKey,
          deliveryDedupeToken: dedupeToken,
        });
      }

      const jobId = buildWebhookJobId(notification.deliveryId);

      try {
        const target = this.resolveWebhookQueue(
          Marketplace.MERCADO_LIVRE,
          notification.topic,
        );
        await target.queue.add(
          target.name,
          {
            marketplace: Marketplace.MERCADO_LIVRE,
            externalUserId: notification.externalUserId,
            topic: notification.topic,
            resource: notification.resource,
            providerDeliveryId: notification.deliveryId,
          },
          {
            jobId,
            attempts: 3,
            backoff: { type: "exponential", delay: 2000 },
            removeOnComplete: 100,
            removeOnFail: 50,
          },
        );
      } catch (error) {
        await this.cacheService.deleteIfMatchesRaw(dedupeKey, dedupeToken);
        await this.auditLogService.updateWebhookStatusSafe(webhookLogId, {
          marketplaceAccountId: account.id,
          userId: account.userId,
          topic: notification.topic,
          resource: notification.resource,
          externalUserId: notification.externalUserId,
          processingStatus: "failed",
          processingError:
            error instanceof Error ? error.message : String(error),
        });
        this.logWebhookOutcome(
          "rejected",
          "queue_add_failed",
          marketplace,
          networkContext,
          notification,
        );
        throw error;
      }

      await this.auditLogService.updateWebhookStatusSafe(webhookLogId, {
        marketplaceAccountId: account.id,
        userId: account.userId,
        topic: notification.topic,
        resource: notification.resource,
        externalUserId: notification.externalUserId,
        processingStatus: "queued",
        queueJobId: jobId,
        processingError: null,
      });

      this.logWebhookOutcome(
        "accepted",
        null,
        marketplace,
        networkContext,
        notification,
        { marketplaceAccountId: account.id, jobId },
      );

      return { status: "queued" };
    } catch (error) {
      if (error instanceof BadRequestException) {
        await this.auditLogService.updateWebhookStatusSafe(webhookLogId, {
          processingStatus: "rejected",
          processingError: error.message,
        });
        this.logWebhookOutcome(
          "rejected",
          error.message,
          marketplace,
          networkContext,
        );
      }
      throw error;
    }
  }

  private async handleShopeeWebhook(
    marketplace: Marketplace,
    networkContext: WebhookNetworkContext,
    body: unknown,
    headers: Record<string, unknown>,
    rawBody?: Buffer,
  ): Promise<WebhookResponse> {
    const webhookLogId = await this.auditLogService.recordWebhookReceivedSafe({
      marketplace,
      requestIp: networkContext.computedRequestIp,
      requestHeaders: this.buildAuditHeaders(headers, networkContext),
      requestBody: body,
      processingStatus: "received",
    });
    this.logWebhookOutcome("received", null, marketplace, networkContext);

    try {
      // O Console envia este ping antes de confirmar o callback. Ele não representa
      // um evento de domínio e não pode criar jobs nem alterar contas. Pushes reais
      // continuam obrigatoriamente protegidos pelo HMAC do Live Push Partner Key.
      const verificationPing = this.isShopeeVerificationPayload(body);
      if (verificationPing) {
        await this.auditLogService.updateWebhookStatusSafe(webhookLogId, {
          processingStatus: "ignored",
          processingError: "verification_ping",
        });
        this.logWebhookOutcome(
          "accepted",
          "verification_ping",
          marketplace,
          networkContext,
        );
        return { status: "ignored", reason: "verification_ping" };
      }

      this.validateShopeePushAuthorization(headers, rawBody);

      const rateLimited = await this.isSoftRateLimited(
        marketplace,
        networkContext.computedRequestIp,
      );
      if (rateLimited) {
        await this.auditLogService.updateWebhookStatusSafe(webhookLogId, {
          processingStatus: "ignored",
          processingError: "rate_limited",
        });
        this.logWebhookOutcome(
          "ignored",
          "rate_limited",
          marketplace,
          networkContext,
        );
        return { status: "ignored", reason: "rate_limited" };
      }

      const parsed = this.parseShopeeWebhook(body);

      if (parsed.accountEvent) {
        return this.handleShopeeAccountEvent(
          parsed.accountEvent,
          webhookLogId,
          marketplace,
          networkContext,
        );
      }

      if (parsed.verificationPing) {
        await this.auditLogService.updateWebhookStatusSafe(webhookLogId, {
          processingStatus: "ignored",
          processingError: "verification_ping",
        });
        this.logWebhookOutcome(
          "ignored",
          "verification_ping",
          marketplace,
          networkContext,
        );
        return { status: "ignored", reason: "verification_ping" };
      }

      if (parsed.notifications.length === 0) {
        await this.auditLogService.updateWebhookStatusSafe(webhookLogId, {
          processingStatus: "ignored",
          processingError: "unsupported_shopee_push",
        });
        this.logWebhookOutcome(
          "ignored",
          "unsupported_shopee_push",
          marketplace,
          networkContext,
        );
        return { status: "ignored", reason: "unsupported_shopee_push" };
      }

      const queuedJobIds: string[] = [];
      let lastNotification: NormalizedShopeeWebhook | undefined;
      let billingSuspendedNotification = false;

      for (const notification of parsed.notifications) {
        lastNotification = notification;
        const accounts =
          await this.marketplaceAccountRepository.findAllByExternalId(
            notification.externalUserId,
            Marketplace.SHOPEE,
          );
        const account = accounts.find((candidate) => candidate.isActive);

        if (!account) {
          billingSuspendedNotification ||= accounts.some(
            (candidate) => candidate.billingSuspendedAt != null,
          );
          this.logWebhookOutcome(
            "ignored",
            billingSuspendedNotification ? "billing_suspended" : "unknown_user",
            marketplace,
            networkContext,
            notification,
          );
          continue;
        }

        const dedupeKey = this.buildDedupeKey(notification.deliveryId);
        const dedupeToken = randomUUID();
        const acquired = await this.cacheService.setIfAbsentRaw(
          dedupeKey,
          dedupeToken,
          ML_WEBHOOK_DEDUP_TTL_SECONDS,
        );

        if (!acquired) {
          this.logWebhookOutcome(
            "deduped",
            "duplicate_delivery",
            marketplace,
            networkContext,
            notification,
            { marketplaceAccountId: account.id },
          );
          continue;
        }

        const jobId = buildWebhookJobId(notification.deliveryId);
        try {
          const target = this.resolveWebhookQueue(
            Marketplace.SHOPEE,
            notification.topic,
          );
          await target.queue.add(
            target.name,
            {
              marketplace: Marketplace.SHOPEE,
              externalUserId: notification.externalUserId,
              topic: notification.topic,
              resource: notification.resource,
              providerDeliveryId: notification.deliveryId,
            },
            {
              jobId,
              attempts: 3,
              backoff: { type: "exponential", delay: 2000 },
              removeOnComplete: 100,
              removeOnFail: 50,
            },
          );
          queuedJobIds.push(jobId);
        } catch (error) {
          await this.cacheService.deleteIfMatchesRaw(dedupeKey, dedupeToken);
          await this.auditLogService.updateWebhookStatusSafe(webhookLogId, {
            marketplaceAccountId: account.id,
            userId: account.userId,
            topic: notification.topic,
            resource: notification.resource,
            externalUserId: notification.externalUserId,
            processingStatus: "failed",
            processingError:
              error instanceof Error ? error.message : String(error),
          });
          this.logWebhookOutcome(
            "rejected",
            "queue_add_failed",
            marketplace,
            networkContext,
            notification,
          );
          throw error;
        }

        await this.auditLogService.updateWebhookStatusSafe(webhookLogId, {
          marketplaceAccountId: account.id,
          userId: account.userId,
          topic: notification.topic,
          resource: notification.resource,
          externalUserId: notification.externalUserId,
          processingStatus: "queued",
          queueJobId: jobId,
          processingError: null,
        });
        this.logWebhookOutcome(
          "accepted",
          null,
          marketplace,
          networkContext,
          notification,
          { marketplaceAccountId: account.id, jobId },
        );
      }

      if (queuedJobIds.length === 0) {
        const ignoredReason = billingSuspendedNotification
          ? "billing_suspended"
          : "no_jobs_queued";
        await this.auditLogService.updateWebhookStatusSafe(webhookLogId, {
          topic: lastNotification?.topic,
          resource: lastNotification?.resource,
          externalUserId: lastNotification?.externalUserId,
          processingStatus: "ignored",
          processingError: ignoredReason,
        });
        return { status: "ignored", reason: ignoredReason };
      }

      return { status: "queued" };
    } catch (error) {
      if (error instanceof HttpException) {
        await this.auditLogService.updateWebhookStatusSafe(webhookLogId, {
          processingStatus: "rejected",
          processingError: error.message,
        });
        this.logWebhookOutcome(
          "rejected",
          error.message,
          marketplace,
          networkContext,
        );
      }
      throw error;
    }
  }

  private async handleShopeeAccountEvent(
    event: ShopeeAccountEvent,
    webhookLogId: string,
    marketplace: Marketplace,
    networkContext: WebhookNetworkContext,
  ): Promise<WebhookResponse> {
    const externalUserId = event.externalUserIds[0];
    const auditReason = event.event;

    if (event.event !== "authorization_cancelled") {
      await this.auditLogService.updateWebhookStatusSafe(webhookLogId, {
        topic: event.event,
        externalUserId,
        processingStatus: "ignored",
        processingError: auditReason,
      });
      this.logWebhookOutcome(
        "accepted",
        auditReason,
        marketplace,
        networkContext,
        {
          deliveryId: event.deliveryId,
          topic: event.event,
          externalUserId,
        },
        { affectedShopIds: event.externalUserIds },
      );

      if (event.event === "authorization_expiring") {
        this.logger.warn(
          JSON.stringify({
            msg: "shopee_authorization_expiring",
            shopIds: event.externalUserIds,
            timestamp: event.timestamp,
          }),
        );
      }

      return { status: "ignored", reason: auditReason };
    }

    const accountGroups = await Promise.all(
      event.externalUserIds.map((shopId) =>
        this.marketplaceAccountRepository.findAllByExternalId(
          shopId,
          Marketplace.SHOPEE,
        ),
      ),
    );
    const activeAccounts = Array.from(
      new Map(
        accountGroups
          .flat()
          .filter((candidate) => candidate.isActive)
          .map((account) => [account.id, account]),
      ).values(),
    );

    if (activeAccounts.length === 0) {
      const ignoredReason = accountGroups
        .flat()
        .some((candidate) => candidate.billingSuspendedAt != null)
        ? "billing_suspended"
        : "unknown_user";
      await this.auditLogService.updateWebhookStatusSafe(webhookLogId, {
        topic: event.event,
        externalUserId,
        processingStatus: "ignored",
        processingError: ignoredReason,
      });
      this.logWebhookOutcome(
        "ignored",
        ignoredReason,
        marketplace,
        networkContext,
        {
          deliveryId: event.deliveryId,
          topic: event.event,
          externalUserId,
        },
      );
      return { status: "ignored", reason: ignoredReason };
    }

    await Promise.all(
      activeAccounts.map((account) =>
        this.marketplaceAccountRepository.update(account.id, {
          isActive: false,
          tokenStatus: "invalid",
          syncStatus: "error",
        }),
      ),
    );

    await this.auditLogService.updateWebhookStatusSafe(webhookLogId, {
      marketplaceAccountId: activeAccounts[0].id,
      userId: activeAccounts[0].userId,
      topic: event.event,
      externalUserId,
      processingStatus: "ignored",
      processingError: auditReason,
    });
    this.logWebhookOutcome(
      "accepted",
      auditReason,
      marketplace,
      networkContext,
      {
        deliveryId: event.deliveryId,
        topic: event.event,
        externalUserId,
      },
      { accountsInvalidated: activeAccounts.length },
    );

    return { status: "ignored", reason: auditReason };
  }

  private resolveMarketplace(param: string): Marketplace {
    const upper = param.toUpperCase() as Marketplace;
    if (!Object.values(Marketplace).includes(upper)) {
      throw new BadRequestException(`Marketplace inválido: ${param}`);
    }
    return upper;
  }

  private parseMercadoLivreWebhook(
    body: unknown,
  ): NormalizedMercadoLivreWebhook {
    if (!this.isPlainObject(body)) {
      throw new BadRequestException("Payload de webhook inválido");
    }

    const topicValue = body["topic"];
    const resourceValue = body["resource"];
    const userIdValue = body["user_id"];
    const applicationIdValue = body["application_id"];
    const deliveryIdValue = body["_id"];

    if (
      typeof topicValue !== "string" ||
      !topicValue.trim() ||
      typeof resourceValue !== "string" ||
      !resourceValue.trim() ||
      !this.isNumericIdentifier(userIdValue)
    ) {
      throw new BadRequestException("Payload de webhook incompleto");
    }

    const topic = topicValue.trim();
    const resource = resourceValue.trim();
    if (
      this.isSupportedTopic(topic) &&
      !ML_TOPIC_RESOURCE_PATTERNS[topic].test(resource)
    ) {
      throw new BadRequestException("Resource de webhook inválido");
    }

    const externalUserId = String(userIdValue).trim();
    const applicationId = this.isNumericIdentifier(applicationIdValue)
      ? String(applicationIdValue).trim()
      : null;
    const deliveryId =
      typeof deliveryIdValue === "string" && deliveryIdValue.trim()
        ? deliveryIdValue.trim()
        : `ml:${topic}:${resource}:${externalUserId}`;

    return {
      deliveryId,
      topic,
      resource,
      externalUserId,
      applicationId,
    };
  }

  private parseShopeeWebhook(body: unknown): ParsedShopeeWebhook {
    if (!this.isPlainObject(body)) {
      throw new BadRequestException("Payload de webhook inválido");
    }

    const data = this.isPlainObject(body["data"]) ? body["data"] : {};
    if (this.isShopeeVerificationPayload(body)) {
      return { notifications: [], verificationPing: true };
    }

    const codeValue = body["code"] ?? body["push_code"] ?? data["code"];
    const timestampValue =
      body["timestamp"] ?? body["time"] ?? data["timestamp"] ?? data["time"];

    if (!this.isScalar(codeValue)) {
      throw new BadRequestException("Payload de webhook Shopee incompleto");
    }

    const code = String(codeValue).trim();
    const timestamp = this.isScalar(timestampValue)
      ? String(timestampValue).trim()
      : String(Math.floor(Date.now() / 1000));

    this.validateShopeePartner(body, data);

    const accountEvent = this.parseShopeeAccountEvent(
      body,
      data,
      code,
      timestamp,
    );
    if (accountEvent) {
      return { notifications: [], accountEvent };
    }

    const shopIdValue = body["shop_id"] ?? data["shop_id"] ?? data["shopid"];
    if (!this.isNumericIdentifier(shopIdValue)) {
      throw new BadRequestException("Payload de webhook Shopee sem shop_id");
    }

    const externalUserId = String(shopIdValue).trim();
    const records = this.extractShopeeDataRecords(data);
    const notifications: NormalizedShopeeWebhook[] = [];

    for (const record of records) {
      const orderIds = this.collectShopeeIdentifiers(record, [
        "ordersn",
        "order_sn",
        "order_id",
        "ordersn_list",
        "order_sn_list",
        "order_list",
      ]);
      for (const orderId of orderIds) {
        const resource = `/orders/${orderId}`;
        notifications.push({
          deliveryId: this.buildShopeeDeliveryId(
            code,
            externalUserId,
            timestamp,
            "orders_v2",
            resource,
          ),
          topic: "orders_v2",
          resource,
          externalUserId,
          code,
          timestamp,
        });
      }

      const itemIds = this.collectShopeeIdentifiers(record, [
        "item_id",
        "item_id_list",
        "item_list",
      ]);
      for (const itemId of itemIds) {
        const resource = `/items/${itemId}`;
        notifications.push({
          deliveryId: this.buildShopeeDeliveryId(
            code,
            externalUserId,
            timestamp,
            "items",
            resource,
          ),
          topic: "items",
          resource,
          externalUserId,
          code,
          timestamp,
        });
      }
    }

    return { notifications };
  }

  private parseShopeeAccountEvent(
    body: Record<string, unknown>,
    data: Record<string, unknown>,
    code: string,
    timestamp: string,
  ): ShopeeAccountEvent | null {
    const eventByCode: Record<string, ShopeeAccountEvent["event"]> = {
      "1": "authorization_granted",
      "2": "authorization_cancelled",
      "12": "authorization_expiring",
    };
    const event = eventByCode[code];
    if (!event) return null;

    const shopIds = new Set<string>();
    const shopKeys = ["shop_id", "shopid", "shop_id_list", "shop_expire_soon"];
    for (const source of [body, data]) {
      for (const key of shopKeys) {
        this.collectShopeeIdentifiersFromValue(source[key], shopKeys, shopIds);
      }
    }

    const externalUserIds = Array.from(shopIds).filter((value) =>
      /^\d+$/.test(value),
    );
    const deliverySubject = externalUserIds.join(",") || "main-account";

    return {
      deliveryId: this.buildShopeeDeliveryId(
        code,
        deliverySubject,
        timestamp,
        event,
        "/authorization",
      ),
      event,
      externalUserIds,
      code,
      timestamp,
    };
  }

  private validateShopeePartner(
    body: Record<string, unknown>,
    data: Record<string, unknown>,
  ): void {
    const configuredPartnerId = (process.env.SHOPEE_PARTNER_ID ?? "").trim();
    const receivedPartnerId = body["partner_id"] ?? data["partner_id"];
    if (
      configuredPartnerId &&
      this.isScalar(receivedPartnerId) &&
      String(receivedPartnerId).trim() !== configuredPartnerId
    ) {
      throw new BadRequestException("partner_id Shopee inválido");
    }
  }

  private validateShopeePushAuthorization(
    headers: Record<string, unknown>,
    rawBody?: Buffer,
  ): void {
    const callbackUrl = (process.env.SHOPEE_PUSH_CALLBACK_URL ?? "").trim();
    const partnerKey = (process.env.SHOPEE_PUSH_PARTNER_KEY ?? "").trim();
    if (!callbackUrl || !partnerKey) {
      throw new ServiceUnavailableException(
        "Validação do Shopee Live Push não configurada",
      );
    }
    if (!rawBody) {
      throw new ServiceUnavailableException(
        "Corpo bruto do Shopee Live Push indisponível",
      );
    }

    const authorization = this.headerValue(headers, "authorization");
    if (!authorization) {
      throw new UnauthorizedException("Assinatura do Shopee Live Push ausente");
    }

    const valid = verifyShopeePushAuthorization({
      callbackUrl,
      rawBody,
      partnerKey,
      authorization,
    });
    if (!valid) {
      throw new UnauthorizedException(
        "Assinatura do Shopee Live Push inválida",
      );
    }
  }

  private headerValue(
    headers: Record<string, unknown>,
    expectedName: string,
  ): string | null {
    const entry = Object.entries(headers).find(
      ([name]) => name.toLowerCase() === expectedName.toLowerCase(),
    );
    if (!entry) return null;
    return this.normalizeOptionalHeader(entry[1]);
  }

  private extractShopeeDataRecords(
    data: Record<string, unknown>,
  ): Record<string, unknown>[] {
    const candidates = [
      data["orders"],
      data["items"],
      data["order_list"],
      data["item_list"],
    ];
    for (const candidate of candidates) {
      if (Array.isArray(candidate)) {
        const records = candidate.filter(this.isPlainObject);
        if (records.length > 0) return records;
      }
    }
    return [data];
  }

  private collectShopeeIdentifiers(
    record: Record<string, unknown>,
    keys: string[],
  ): string[] {
    const values = new Set<string>();
    for (const key of keys) {
      this.collectShopeeIdentifiersFromValue(record[key], keys, values);
    }
    return Array.from(values);
  }

  private collectShopeeIdentifiersFromValue(
    value: unknown,
    keys: string[],
    values: Set<string>,
  ): void {
    if (this.isScalar(value)) {
      const normalized = String(value).trim();
      if (!normalized) return;
      const parts = normalized.includes(",")
        ? normalized.split(",").map((part) => part.trim())
        : [normalized];
      for (const part of parts) {
        if (part) values.add(part);
      }
      return;
    }

    if (Array.isArray(value)) {
      for (const entry of value) {
        this.collectShopeeIdentifiersFromValue(entry, keys, values);
      }
      return;
    }

    if (this.isPlainObject(value)) {
      for (const key of keys) {
        this.collectShopeeIdentifiersFromValue(value[key], keys, values);
      }
    }
  }

  private isShopeeVerificationPayload(body: unknown): boolean {
    if (!this.isPlainObject(body)) return false;
    if (String(body["code"]).trim() !== SHOPEE_VERIFICATION_CODE) return false;

    const data = body["data"];
    if (!this.isPlainObject(data)) return false;

    const bodyKeys = Object.keys(body).sort();
    const dataKeys = Object.keys(data);
    return (
      bodyKeys.length === 2 &&
      bodyKeys[0] === "code" &&
      bodyKeys[1] === "data" &&
      dataKeys.length === 1 &&
      dataKeys[0] === "verify_info" &&
      data["verify_info"] === SHOPEE_VERIFICATION_INFO
    );
  }

  private buildShopeeDeliveryId(
    code: string,
    shopId: string,
    timestamp: string,
    topic: string,
    resource: string,
  ): string {
    return `shopee:${shopId}:${code}:${timestamp}:${topic}:${resource}`;
  }

  private async isSoftRateLimited(
    marketplace: Marketplace,
    ip: string,
  ): Promise<boolean> {
    const [globalCount, sourceCount] = await Promise.all([
      this.cacheService.incr(
        `webhook:ingress:${marketplace}:__global__`,
        ML_WEBHOOK_RATE_LIMIT_WINDOW_SECONDS,
      ),
      this.cacheService.incr(
        `webhook:ingress:${marketplace}:${ip}`,
        ML_WEBHOOK_RATE_LIMIT_WINDOW_SECONDS,
      ),
    ]);
    return (
      globalCount > ML_WEBHOOK_RATE_LIMIT_MAX_GLOBAL ||
      sourceCount > ML_WEBHOOK_RATE_LIMIT_MAX_PER_IP
    );
  }

  private buildDedupeKey(deliveryId: string): string {
    return `webhook:delivery:${deliveryId}`;
  }

  private buildPublicOffersCoalesceKey(marketplaceAccountId: string): string {
    return `webhook:public-offers:refresh:${marketplaceAccountId}`;
  }

  private resolveWebhookQueue(
    marketplace: Marketplace,
    topic: string,
  ): { name: string; queue: Queue } {
    if (topic === "public_candidates" && this.promotionsWebhookQueue) {
      return {
        name: SYNC_QUEUES.WEBHOOK_PROMOTIONS_INGEST,
        queue: this.promotionsWebhookQueue,
      };
    }
    if (
      marketplace === Marketplace.MERCADO_LIVRE &&
      this.mercadoLivreWebhookQueue
    ) {
      return {
        name: SYNC_QUEUES.WEBHOOK_MERCADO_LIVRE_INGEST,
        queue: this.mercadoLivreWebhookQueue,
      };
    }
    if (marketplace === Marketplace.SHOPEE && this.shopeeWebhookQueue) {
      return {
        name: SYNC_QUEUES.WEBHOOK_SHOPEE_INGEST,
        queue: this.shopeeWebhookQueue,
      };
    }
    this.logger.warn(
      `Fila isolada não registrada para marketplace=${marketplace} topic=${topic}; usando fila legada`,
    );
    return {
      name: SYNC_QUEUES.WEBHOOK_INGEST,
      queue: this.marketplaceWebhookQueue,
    };
  }

  private async enqueueCoalescedPublicOffersRefresh(input: {
    webhookLogId: string | null;
    marketplace: Marketplace;
    networkContext: WebhookNetworkContext;
    notification: NormalizedMercadoLivreWebhook;
    account: { id: string; userId: string };
    deliveryDedupeKey: string;
    deliveryDedupeToken: string;
  }): Promise<WebhookResponse> {
    const coalesceKey = this.buildPublicOffersCoalesceKey(input.account.id);
    const coalesceToken = randomUUID();
    const acquired = await this.cacheService.setIfAbsentRaw(
      coalesceKey,
      coalesceToken,
      ML_PUBLIC_OFFERS_COALESCE_TTL_SECONDS,
    );

    if (!acquired) {
      await this.auditLogService.updateWebhookStatusSafe(input.webhookLogId, {
        marketplaceAccountId: input.account.id,
        userId: input.account.userId,
        topic: input.notification.topic,
        resource: input.notification.resource,
        externalUserId: input.notification.externalUserId,
        processingStatus: "ignored",
        processingError: "coalesced_public_offers",
      });
      this.logWebhookOutcome(
        "deduped",
        "coalesced_public_offers",
        input.marketplace,
        input.networkContext,
        input.notification,
        { marketplaceAccountId: input.account.id },
      );
      return { status: "ignored", reason: "coalesced_public_offers" };
    }

    const jobId = buildPublicOffersRefreshJobId(
      input.account.id,
      coalesceToken,
    );
    try {
      await this.promotionsRefreshQueue.add(
        SYNC_QUEUES.PROMOTIONS_RECONCILE,
        {
          marketplaceAccountId: input.account.id,
          marketplace: input.marketplace,
        },
        {
          jobId,
          attempts: 3,
          backoff: { type: "exponential", delay: 10_000 },
          removeOnComplete: true,
          removeOnFail: false,
          delay: ML_PUBLIC_OFFERS_COALESCE_TTL_SECONDS * 1000,
        },
      );
    } catch (error) {
      await Promise.all([
        this.cacheService.deleteIfMatchesRaw(
          input.deliveryDedupeKey,
          input.deliveryDedupeToken,
        ),
        this.cacheService.deleteIfMatchesRaw(coalesceKey, coalesceToken),
      ]);
      await this.auditLogService.updateWebhookStatusSafe(input.webhookLogId, {
        marketplaceAccountId: input.account.id,
        userId: input.account.userId,
        topic: input.notification.topic,
        resource: input.notification.resource,
        externalUserId: input.notification.externalUserId,
        processingStatus: "failed",
        processingError:
          error instanceof Error ? error.message : String(error),
      });
      this.logWebhookOutcome(
        "rejected",
        "promotion_refresh_queue_add_failed",
        input.marketplace,
        input.networkContext,
        input.notification,
      );
      throw error;
    }

    await this.auditLogService.updateWebhookStatusSafe(input.webhookLogId, {
      marketplaceAccountId: input.account.id,
      userId: input.account.userId,
      topic: input.notification.topic,
      resource: input.notification.resource,
      externalUserId: input.notification.externalUserId,
      processingStatus: "queued",
      queueJobId: jobId,
      processingError: null,
    });
    this.logWebhookOutcome(
      "accepted",
      "coalesced_public_offers_refresh",
      input.marketplace,
      input.networkContext,
      input.notification,
      { marketplaceAccountId: input.account.id, jobId },
    );
    return { status: "queued" };
  }

  private normalizeIp(ip: string | undefined): string {
    const value = (ip ?? "").trim();
    if (!value) {
      return "unknown";
    }
    return value.startsWith("::ffff:") ? value.slice(7) : value;
  }

  private isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }

  private isNumericIdentifier(value: unknown): value is string | number {
    if (typeof value === "number") {
      return Number.isInteger(value) && value > 0;
    }
    return typeof value === "string" && /^\d+$/.test(value.trim());
  }

  private isScalar(value: unknown): value is string | number {
    return (
      (typeof value === "string" && value.trim().length > 0) ||
      (typeof value === "number" && Number.isFinite(value))
    );
  }

  private isSupportedTopic(value: unknown): value is SupportedMlTopic {
    return (
      value === "orders_v2" ||
      value === "items" ||
      value === "shipments" ||
      value === "post_purchase" ||
      value === "public_candidates" ||
      value === "public_offers"
    );
  }

  private buildNetworkContext(
    input: WebhookNetworkInput,
    marketplace: Marketplace,
  ): WebhookNetworkContext {
    const socketRemoteAddress = this.normalizeIp(input.socketRemoteAddress);
    const xForwardedForRaw = this.normalizeOptionalHeader(
      input.xForwardedForRaw,
    );
    const xRealIpRaw = this.normalizeOptionalHeader(input.xRealIpRaw);
    const cfConnectingIpRaw = this.normalizeOptionalHeader(
      input.cfConnectingIpRaw,
    );
    const computedRequestIp = this.resolveWebhookSourceIp({
      requestIp: input.requestIp,
      socketRemoteAddress,
      xForwardedForRaw,
      xRealIpRaw,
      cfConnectingIpRaw,
    });
    // A allowlist de origem é uma regra exclusiva do Mercado Livre.
    // Shopee autentica o Push pelo HMAC do header Authorization.
    const appliesIpAllowlist = marketplace === Marketplace.MERCADO_LIVRE;
    const allowlistMatched = appliesIpAllowlist
      ? ML_ALLOWED_IPS.has(computedRequestIp)
      : null;

    return {
      computedRequestIp,
      socketRemoteAddress,
      xForwardedForRaw,
      xRealIpRaw,
      cfConnectingIpRaw,
      allowlistMatched,
      ipMismatch: appliesIpAllowlist && allowlistMatched === false,
    };
  }

  /**
   * O container da API só é exposto pelo edge interno. Nesse limite de confiança,
   * priorizamos o IP original informado pelo Cloudflare e, como fallback, o
   * primeiro hop do X-Forwarded-For que o Nginx preserva.
   *
   * A allowlist continua apenas observacional; o limite global impede que um
   * header de origem forjado remova a proteção de ingress.
   */
  private resolveWebhookSourceIp(input: {
    requestIp?: string;
    socketRemoteAddress: string;
    xForwardedForRaw: string | null;
    xRealIpRaw: string | null;
    cfConnectingIpRaw: string | null;
  }): string {
    const cfConnectingIp = this.firstForwardedIp(input.cfConnectingIpRaw);
    if (cfConnectingIp) return cfConnectingIp;

    const forwardedIp = this.firstForwardedIp(input.xForwardedForRaw);
    if (forwardedIp) return forwardedIp;

    return this.normalizeIp(
      input.xRealIpRaw ?? input.requestIp ?? input.socketRemoteAddress,
    );
  }

  private firstForwardedIp(value: string | null): string | null {
    if (!value) return null;
    const candidate = this.normalizeIp(value.split(",")[0]);
    return candidate === "unknown" ? null : candidate;
  }

  private buildAuditHeaders(
    headers: Record<string, unknown>,
    networkContext: WebhookNetworkContext,
  ): Record<string, unknown> {
    const sanitizedHeaders = Object.fromEntries(
      Object.entries(headers).map(([name, value]) => [
        name,
        name.toLowerCase() === "authorization" ? "[REDACTED]" : value,
      ]),
    );
    return {
      ...sanitizedHeaders,
      __networkContext: {
        computedRequestIp: networkContext.computedRequestIp,
        socketRemoteAddress: networkContext.socketRemoteAddress,
        xForwardedForRaw: networkContext.xForwardedForRaw,
        xRealIpRaw: networkContext.xRealIpRaw,
        cfConnectingIpRaw: networkContext.cfConnectingIpRaw,
        allowlistMatched: networkContext.allowlistMatched,
        ipMismatch: networkContext.ipMismatch,
      },
    };
  }

  private async incrementIpMismatchCounter(
    marketplace: Marketplace,
  ): Promise<number> {
    const day = new Date().toISOString().slice(0, 10);
    return this.cacheService.incr(
      `webhook:ip-mismatch:${marketplace}:${day}`,
      60 * 60 * 24 * 7,
    );
  }

  private normalizeOptionalHeader(value: unknown): string | null {
    if (Array.isArray(value)) {
      const normalized = value
        .map((entry) => String(entry).trim())
        .filter((entry) => entry.length > 0)
        .join(", ");
      return normalized.length > 0 ? normalized : null;
    }

    if (typeof value === "string") {
      const normalized = value.trim();
      return normalized.length > 0 ? normalized : null;
    }

    if (value == null) {
      return null;
    }

    const normalized = String(value).trim();
    return normalized.length > 0 ? normalized : null;
  }

  private logWebhookOutcome(
    outcome: "received" | "accepted" | "ignored" | "deduped" | "rejected",
    reason: string | null,
    marketplace: Marketplace,
    networkContext: WebhookNetworkContext,
    notification?: Partial<NormalizedWebhookLogNotification>,
    extra?: Record<string, unknown>,
  ): void {
    const payload = {
      msg: "webhook_ingress",
      outcome,
      reason,
      marketplace,
      computedRequestIp: networkContext.computedRequestIp,
      socketRemoteAddress: networkContext.socketRemoteAddress,
      xForwardedForRaw: networkContext.xForwardedForRaw,
      xRealIpRaw: networkContext.xRealIpRaw,
      allowlistMatched: networkContext.allowlistMatched,
      ipMismatch: networkContext.ipMismatch,
      topic: notification?.topic ?? null,
      resource: notification?.resource ?? null,
      externalUserId: notification?.externalUserId ?? null,
      deliveryId: notification?.deliveryId ?? null,
      ...extra,
    };

    if (outcome === "received" || outcome === "accepted") {
      this.logger.log(JSON.stringify(payload));
      return;
    }

    this.logger.warn(JSON.stringify(payload));
  }
}
