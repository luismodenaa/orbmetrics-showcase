import { Injectable, Logger, Optional } from "@nestjs/common";
import { NotificationType } from "@prisma/client";
import { formatInTimeZone } from "date-fns-tz";
import {
  CacheService,
  MarketplaceAccountRepository,
  MlRateLimitError,
  NotificationService,
  PromotionsService,
  UserPreferencesRepository,
  UsersService,
} from "@orbmetrics/core";
import { randomUUID } from "node:crypto";

const PUBLIC_CANDIDATE_COALESCE_TTL_SECONDS = 5 * 60;

const PROMOTION_ID_OPTIONAL_WEBHOOK_TYPES = new Set([
  "DOD",
  "LIGHTNING",
  "PRICE_DISCOUNT",
]);

/**
 * Processa webhooks dos tópicos `public_candidates` e `public_offers`.
 *
 * Fluxo correto:
 *   1. Webhook chega → handler resolve o candidato ou a oferta na integração
 *   2. Promoções com ID são sincronizadas no banco por `syncSinglePromotion()`
 *   3. Tipos item-scoped sem ID são tratados pelo evento, sem buscar campanha inexistente
 *   4. Handler cria notificação e as telas seguem lendo apenas do banco
 */
@Injectable()
export class PromotionsWebhookService {
  private readonly logger = new Logger(PromotionsWebhookService.name);

  constructor(
    private readonly accountRepository: MarketplaceAccountRepository,
    private readonly promotionsService: PromotionsService,
    private readonly notificationService: NotificationService,
    private readonly usersService: UsersService,
    private readonly userPreferencesRepository: UserPreferencesRepository,
    @Optional() private readonly cacheService?: CacheService,
  ) {}

  /**
   * public_candidates: ML convidou itens do seller para participar de uma promoção.
   * O resource contém o ID do candidato; a resposta pode omitir promotion_id em tipos item-scoped.
   */
  async handleCandidate(
    marketplaceAccountId: string,
    resource: string,
  ): Promise<void> {
    const candidateId = this.extractLastSegment(resource);
    if (!candidateId) {
      this.logger.warn(
        `[promotions-webhook] Não foi possível extrair candidateId de: ${resource}`,
      );
      return;
    }

    const account = await this.accountRepository.findById(marketplaceAccountId);
    if (!account) {
      this.logger.warn(
        `[promotions-webhook] Conta ${marketplaceAccountId} não encontrada`,
      );
      return;
    }

    // Busca o candidato no ML para obter type e, quando a campanha expõe, promotion_id.
    let promotionId: string;
    let promotionType: string;
    try {
      const candidate = await this.promotionsService.getCandidate(
        marketplaceAccountId,
        candidateId,
      );
      promotionId = candidate.promotion_id?.trim();
      promotionType = this.normalizePromotionType(candidate.type);
      if (!promotionId) {
        if (this.isPromotionIdOptionalWebhookType(promotionType)) {
          await this.notifyPromotionlessCandidate({
            marketplaceAccountId,
            userId: account.userId,
            candidateId,
            itemId: candidate.item_id,
            promotionType,
          });
          return;
        }
        throw new Error(
          `Candidato ${candidateId} do tipo ${candidate.type} retornado sem promotion_id`,
        );
      }
    } catch (err) {
      if (err instanceof MlRateLimitError) {
        throw err;
      }
      this.logger.error(
        `[promotions-webhook] Falha ao buscar candidato ${candidateId}: ${String(err)}`,
      );
      throw err;
    }

    const coalesceKey = `webhook:public-candidate:promotion:${marketplaceAccountId}:${promotionId}`;
    const coalesceToken = randomUUID();
    const acquired = this.cacheService
      ? await this.cacheService.setIfAbsentRaw(
          coalesceKey,
          coalesceToken,
          PUBLIC_CANDIDATE_COALESCE_TTL_SECONDS,
        )
      : true;
    if (!acquired) {
      this.logger.log(
        `[promotions-webhook] public_candidates coalescido account=${marketplaceAccountId} promotion=${promotionId}`,
      );
      return;
    }

    try {
      const user = await this.usersService.findById(account.userId);
      const timezone = user?.timezone ?? "America/Sao_Paulo";

      // Sincroniza a promoção completa (detalhes + itens) no banco
      const promotion = await this.promotionsService.syncSinglePromotion(
        marketplaceAccountId,
        promotionId,
        promotionType,
      );

      if (!promotion) {
        this.logger.warn(
          `[promotions-webhook] Sync falhou para promoção ${promotionId} — notificação ignorada`,
        );
        return;
      }

      const preferences =
        await this.userPreferencesRepository.findNotificationPreferencesByUserId(
          account.userId,
        );
      if (preferences?.promotionInviteNotificationsEnabled === false) {
        this.logger.log(
          `[promotions-webhook] PROMOTION_INVITE ignorada por preferência userId=${account.userId} promoção=${promotionId}`,
        );
        return;
      }

      // Cria notificação com dados do banco
      const period = this.formatPeriod(
        promotion.start_date,
        promotion.finish_date,
        timezone,
      );
      const deadlineText = promotion.deadline_date
        ? this.formatDeadline(promotion.deadline_date, timezone)
        : null;

      const title = `Convite de promoção — ${promotion.name}`;
      const body = [
        `Seus itens foram convidados para participar de uma ${this.friendlyType(promotion.type)}.`,
        `Período: ${period}.`,
        deadlineText ? `Prazo para aceitar: ${deadlineText}.` : null,
      ]
        .filter(Boolean)
        .join(" ");
      const dedupeKey = this.buildPromotionInviteDedupeKey({
        marketplaceAccountId,
        promotionId,
        promotionType,
      });

      const created = await this.notificationService.createOnce(
        account.userId,
        NotificationType.PROMOTION_INVITE,
        title,
        body,
        dedupeKey,
        {
          marketplaceAccountId,
          promotionId,
          promotionType,
          candidateId,
          actionUrl: `/dashboard/gestao/promocoes?accountId=${marketplaceAccountId}`,
          deadlineDate: promotion.deadline_date,
        },
      );

      if (!created) {
        this.logger.log(
          `[promotions-webhook] PROMOTION_INVITE duplicada ignorada userId=${account.userId} promoção=${promotionId}`,
        );
        return;
      }

      this.logger.log(
        `[promotions-webhook] PROMOTION_INVITE criada para userId=${account.userId} promoção=${promotionId}`,
      );
    } catch (error) {
      if (this.cacheService) {
        try {
          await this.cacheService.deleteIfMatchesRaw(
            coalesceKey,
            coalesceToken,
          );
        } catch (releaseError) {
          this.logger.warn(
            `[promotions-webhook] Falha ao liberar coalescing após erro: ${String(releaseError)}`,
          );
        }
      }
      throw error;
    }
  }

  /**
   * public_offers: mudança de status de uma oferta (iniciada, encerrada, etc.).
   * Sincroniza os dados no banco para a tela ficar atualizada.
   */
  async handleOffer(
    marketplaceAccountId: string,
    resource: string,
  ): Promise<void> {
    const offerId = this.extractLastSegment(resource);
    if (!offerId) {
      this.logger.warn(
        `[promotions-webhook] Não foi possível extrair offerId de: ${resource}`,
      );
      return;
    }

    const offer = await this.promotionsService.getOffer(
      marketplaceAccountId,
      offerId,
    );

    this.logger.log(
      `[promotions-webhook] public_offers recebido account=${marketplaceAccountId} offerId=${offerId} promotionId=${offer.promotion_id}`,
    );

    const promotionType = this.normalizePromotionType(offer.type);
    const promotionId = offer.promotion_id?.trim();
    if (!promotionId) {
      if (this.isPromotionIdOptionalWebhookType(promotionType)) {
        this.logger.log(
          `[promotions-webhook] oferta ${promotionType} ${offerId} sem promotion_id; sync de campanha ignorado`,
        );
        return;
      }
      throw new Error(
        `Oferta ${offerId} do tipo ${offer.type} retornada sem promotion_id`,
      );
    }

    await this.promotionsService.syncSinglePromotion(
      marketplaceAccountId,
      promotionId,
      promotionType,
    );
  }

  // ── Helpers ──────────────────────────────────────────────────────────────────

  private extractLastSegment(resource: string): string | null {
    const trimmed = resource.trim().split("?")[0] ?? "";
    const parts = trimmed.split("/").filter(Boolean);
    return parts.length > 0 ? (parts[parts.length - 1] ?? null) : null;
  }

  private buildPromotionInviteDedupeKey(input: {
    marketplaceAccountId: string;
    promotionId: string;
    promotionType: string;
  }): string {
    return [
      "promotion-invite",
      input.marketplaceAccountId,
      input.promotionType,
      input.promotionId,
    ].join(":");
  }

  private async notifyPromotionlessCandidate(input: {
    marketplaceAccountId: string;
    userId: string;
    candidateId: string;
    itemId: string;
    promotionType: string;
  }): Promise<void> {
    const preferences =
      await this.userPreferencesRepository.findNotificationPreferencesByUserId(
        input.userId,
      );
    if (preferences?.promotionInviteNotificationsEnabled === false) {
      return;
    }

    const created = await this.notificationService.createOnce(
      input.userId,
      NotificationType.PROMOTION_INVITE,
      `Convite de ${this.friendlyType(input.promotionType)}`,
      `O item ${input.itemId} foi convidado para participar de ${this.friendlyType(input.promotionType)}. Consulte a área de promoções para revisar as condições.`,
      [
        "promotion-invite",
        input.marketplaceAccountId,
        input.promotionType,
        input.candidateId,
      ].join(":"),
      {
        marketplaceAccountId: input.marketplaceAccountId,
        promotionId: null,
        promotionType: input.promotionType,
        candidateId: input.candidateId,
        itemId: input.itemId,
        actionUrl: `/dashboard/gestao/promocoes?accountId=${input.marketplaceAccountId}`,
      },
    );

    this.logger.log(
      created
        ? `[promotions-webhook] convite ${input.promotionType} sem promotion_id notificado candidate=${input.candidateId}`
        : `[promotions-webhook] convite ${input.promotionType} duplicado ignorado candidate=${input.candidateId}`,
    );
  }

  private normalizePromotionType(type: string): string {
    return type.trim().toUpperCase();
  }

  private isPromotionIdOptionalWebhookType(type: string): boolean {
    return PROMOTION_ID_OPTIONAL_WEBHOOK_TYPES.has(type);
  }

  private friendlyType(type: string): string {
    const map: Record<string, string> = {
      DEAL: "campanha tradicional",
      SELLER_CAMPAIGN: "campanha do vendedor",
      MARKETPLACE_CAMPAIGN: "campanha com co-participação ML",
      LIGHTNING: "oferta relâmpago",
      DOD: "oferta do dia",
      VOLUME: "campanha de volume",
      PRICE_DISCOUNT: "desconto individual",
      SELLER_COUPON_CAMPAIGN: "campanha de cupons",
      SMART: "campanha automatizada",
      PRICE_MATCHING: "campanha de preços competitivos",
      UNHEALTHY_STOCK: "campanha de liquidação de estoque",
    };
    return map[type] ?? type;
  }

  private formatPeriod(
    startDate: string,
    finishDate: string,
    timezone: string,
  ): string {
    const fmt = (d: string) => {
      try {
        return formatInTimeZone(new Date(d), timezone, "dd/MM");
      } catch {
        return d;
      }
    };
    return `${fmt(startDate)} → ${fmt(finishDate)}`;
  }

  private formatDeadline(deadlineDate: string, timezone: string): string {
    try {
      const d = new Date(deadlineDate);
      const diffH = Math.floor((d.getTime() - Date.now()) / 3_600_000);
      if (diffH < 0) return "expirado";
      if (diffH < 24) return `hoje, ${formatInTimeZone(d, timezone, "HH:mm")}`;
      if (diffH < 48) return "amanhã";
      return formatInTimeZone(d, timezone, "dd/MM");
    } catch {
      return deadlineDate;
    }
  }
}
