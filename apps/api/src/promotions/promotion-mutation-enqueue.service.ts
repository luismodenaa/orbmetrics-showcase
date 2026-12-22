import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import { InjectQueue } from "@nestjs/bullmq";
import { Queue } from "bullmq";
import { randomUUID } from "crypto";
import { addMonths, subSeconds } from "date-fns";
import {
  EnqueuedPromotionMutation,
  EnqueuePromotionMutationInput,
  ItemRepository,
  ML_MINIMUM_PROMOTION_DISCOUNT_PERCENT,
  PROMOTION_MUTATION_JOB_NAME,
  PromotionMutationJobData,
  PromotionMutationRepository,
  PromotionsService,
  sanitizeObservabilityText,
  SYNC_QUEUES,
  validateMinimumPromotionDiscount,
} from "@orbmetrics/core";

const SELLER_CAMPAIGN_MAX_PERIOD_MONTHS = 1;

@Injectable()
export class PromotionMutationEnqueueService {
  private readonly logger = new Logger(PromotionMutationEnqueueService.name);

  constructor(
    private readonly repository: PromotionMutationRepository,
    private readonly itemRepository: ItemRepository,
    private readonly promotionsService: PromotionsService,
    @InjectQueue(SYNC_QUEUES.PROMOTION_MUTATIONS)
    private readonly queue: Queue<PromotionMutationJobData>,
  ) {}

  async enqueue(
    input: EnqueuePromotionMutationInput,
  ): Promise<EnqueuedPromotionMutation> {
    const items = this.normalizeItems(input.items);
    if (input.operation === "CREATE" || input.operation === "DUPLICATE") {
      this.assertSellerCampaignPeriodAllowed(input.startDate, input.finishDate);
    }
    if (input.operation === "PARTICIPATE") {
      if (!input.campaignMlId || !input.campaignType) {
        throw new BadRequestException(
          "Campanha e tipo são obrigatórios para participar de uma promoção",
        );
      }
      await this.promotionsService.validateParticipationItems(
        input.marketplaceAccountId,
        input.campaignMlId,
        input.campaignType,
        items,
      );
    }
    await this.assertItemsRespectMinimumDiscount(
      input.marketplaceAccountId,
      items,
    );
    const requestId = randomUUID();
    const jobId = `promotion-mutation-${requestId}`;
    const request = await this.repository.createRequest(
      {
        ...input,
        items,
      },
      {
        id: requestId,
        jobId,
      },
    );

    try {
      await this.queue.add(
        PROMOTION_MUTATION_JOB_NAME,
        {
          requestId: request.id,
          userId: input.ownerId,
          requestedByUserId: input.requestedByUserId,
          marketplaceAccountId: input.marketplaceAccountId,
          marketplace: input.marketplace,
          operation: input.operation,
        },
        {
          jobId,
          attempts: 6,
          backoff: { type: "exponential", delay: 30_000 },
          removeOnComplete: 50,
          removeOnFail: false,
        },
      );
    } catch (error) {
      const message = sanitizeObservabilityText(String(error), 2_000);
      await this.repository.fail(request.id, message);
      this.logger.error(
        `Falha ao enfileirar mutação de promoção requestId=${request.id}: ${message}`,
      );
      throw error;
    }

    return {
      requestId: request.id,
      jobId,
      status: "queued",
      operation: input.operation,
      queuedItems: items.length,
    };
  }

  private normalizeItems(
    items: EnqueuePromotionMutationInput["items"],
  ): EnqueuePromotionMutationInput["items"] {
    if (!Array.isArray(items) || items.length === 0) {
      throw new BadRequestException("A promoção deve conter ao menos um item");
    }

    const byItemId = new Map<string, EnqueuePromotionMutationInput["items"][number]>();
    for (const item of items) {
      const mlItemId = item.mlItemId.trim();
      if (!mlItemId) {
        throw new BadRequestException("Item da promoção sem mlItemId");
      }
      byItemId.set(mlItemId, {
        mlItemId,
        dealPrice: this.normalizeMoney(item.dealPrice),
        topDealPrice: this.normalizeMoney(item.topDealPrice),
        offerId: item.offerId?.trim() || null,
        stock: item.stock ?? null,
        listingPrice: this.normalizeMoney(item.listingPrice),
      });
    }
    const normalizedItems = Array.from(byItemId.values());
    if (normalizedItems.length === 0) {
      throw new BadRequestException("A promoção deve conter ao menos um item");
    }

    return normalizedItems;
  }

  private async assertItemsRespectMinimumDiscount(
    marketplaceAccountId: string,
    items: EnqueuePromotionMutationInput["items"],
  ): Promise<void> {
    const itemIds = items.map((item) => item.mlItemId);
    const localItems =
      await this.itemRepository.findPromotionPriceMutationEligibilityForAccount(
        itemIds,
        marketplaceAccountId,
      );
    const localById = new Map(localItems.map((item) => [item.externalId, item]));

    for (const item of items) {
      const localItem = localById.get(item.mlItemId);
      const listingPrice = item.listingPrice ?? null;
      if (listingPrice !== null) {
        this.assertListingPriceMutationAllowed(item.mlItemId, localItem);
      }
      const originalPrice = listingPrice ?? localItem?.price ?? null;
      if (
        typeof originalPrice !== "number" ||
        !Number.isFinite(originalPrice) ||
        originalPrice <= 0
      ) {
        continue;
      }

      for (const dealPrice of [item.dealPrice, item.topDealPrice]) {
        if (
          typeof dealPrice !== "number" ||
          !Number.isFinite(dealPrice) ||
          dealPrice <= 0
        ) {
          continue;
        }

        const result = validateMinimumPromotionDiscount({
          originalPrice,
          dealPrice,
        });
        if (result.valid || result.maxDealPrice === null) continue;

        throw new BadRequestException(
          `O Mercado Livre exige desconto maior que ${ML_MINIMUM_PROMOTION_DISCOUNT_PERCENT}%. Ajuste ${item.mlItemId} para no máximo ${this.formatMoney(result.maxDealPrice)}.`,
        );
      }
    }
  }

  private assertListingPriceMutationAllowed(
    mlItemId: string,
    localItem:
      | Awaited<
          ReturnType<
            ItemRepository["findPromotionPriceMutationEligibilityForAccount"]
          >
        >[number]
      | undefined,
  ): void {
    if (!localItem) {
      throw new BadRequestException(
        `Não foi possível validar o anúncio ${mlItemId} para alteração de preço. Reconcile os itens antes de tentar novamente.`,
      );
    }

    if (localItem.priceAutomationEnabled !== false) {
      throw new BadRequestException(
        `O anúncio ${mlItemId} está com automação de preço ativa ou sem sincronização recente no Mercado Livre. Não é possível alterar o preço do anúncio pela promoção.`,
      );
    }

    if (localItem.variationCount > 0) {
      throw new BadRequestException(
        `O anúncio ${mlItemId} possui variações. A alteração de preço do anúncio pela promoção ainda não suporta variações.`,
      );
    }
  }

  private normalizeMoney(value: number | null | undefined): number | null {
    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
      return null;
    }
    return Math.round(value * 100) / 100;
  }

  private assertSellerCampaignPeriodAllowed(
    startDate: string,
    finishDate: string,
  ): void {
    const start = this.parseLocalDateTime(startDate);
    const finish = this.parseLocalDateTime(finishDate);
    if (!start || !finish) {
      throw new BadRequestException(
        "Datas da campanha devem estar no formato YYYY-MM-DDTHH:mm:ss.",
      );
    }
    if (finish.getTime() <= start.getTime()) {
      throw new BadRequestException("A data de fim deve ser posterior à data de início.");
    }

    const maxFinish = subSeconds(
      addMonths(start, SELLER_CAMPAIGN_MAX_PERIOD_MONTHS),
      1,
    );
    if (finish.getTime() > maxFinish.getTime()) {
      throw new BadRequestException(
        `O Mercado Livre permite campanhas do vendedor por no máximo 1 mês. Ajuste a data de fim para até ${this.formatLocalDate(maxFinish)}.`,
      );
    }
  }

  private parseLocalDateTime(value: string): Date | null {
    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})$/.exec(value);
    if (!match) return null;
    const [, year, month, day, hour, minute, second] = match;
    const date = new Date(
      Number(year),
      Number(month) - 1,
      Number(day),
      Number(hour),
      Number(minute),
      Number(second),
    );
    if (
      date.getFullYear() !== Number(year) ||
      date.getMonth() !== Number(month) - 1 ||
      date.getDate() !== Number(day) ||
      date.getHours() !== Number(hour) ||
      date.getMinutes() !== Number(minute) ||
      date.getSeconds() !== Number(second)
    ) {
      return null;
    }
    return date;
  }

  private formatLocalDate(value: Date): string {
    return value.toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  }

  private formatMoney(value: number): string {
    return value.toLocaleString("pt-BR", {
      style: "currency",
      currency: "BRL",
    });
  }
}
