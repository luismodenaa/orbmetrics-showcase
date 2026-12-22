import type {
  PromotionMutationFailureStageValue,
  PromotionMutationFailureView,
} from "./promotion-mutation.types";

const KNOWN_FAILURES: Array<{
  patterns: string[];
  failure: PromotionMutationFailureView;
}> = [
  {
    patterns: ["seller_proposition_title", "may only be characters long"],
    failure: {
      code: "CAMPAIGN_NAME_TOO_LONG",
      category: "validation",
      message: "O nome da campanha ultrapassa o limite aceito pelo Mercado Livre.",
      retryable: false,
      recommendedAction: "rename_campaign",
    },
  },
  {
    patterns: ["the name already exists", "name already exists"],
    failure: {
      code: "CAMPAIGN_NAME_ALREADY_EXISTS",
      category: "validation",
      message: "Já existe uma campanha com esse nome no Mercado Livre.",
      retryable: false,
      recommendedAction: "rename_campaign",
    },
  },
  {
    patterns: [
      "start_date cannot be earlier than today",
      "finish_date cannot be earlier than startdate",
      "maximum period cannot exceed the allowed",
      "maximum period can not exceed the allowed",
      "start and finish dates must be in local format",
    ],
    failure: {
      code: "CAMPAIGN_DATES_INVALID",
      category: "validation",
      message: "O Mercado Livre recusou o período informado para a campanha.",
      retryable: false,
      recommendedAction: "adjust_campaign_dates",
    },
  },
  {
    patterns: ["item(ns) falharam ao entrar na promoção", "itens falharam ao entrar na promoção"],
    failure: {
      code: "ITEM_APPLICATION_PARTIAL",
      category: "provider",
      message: "Um ou mais anúncios não foram adicionados à campanha.",
      retryable: false,
      recommendedAction: "review_failed_items",
    },
  },
  {
    patterns: ["desconto maior que 5%", "minimum_discount_percent"],
    failure: {
      code: "DISCOUNT_BELOW_MINIMUM",
      category: "validation",
      message: "O Mercado Livre exige desconto maior que 5% para este anúncio.",
      retryable: false,
      recommendedAction: "adjust_price",
    },
  },
  {
    patterns: ["desconto não é crível", "desconto não e crível", "not credible"],
    failure: {
      code: "DISCOUNT_NOT_CREDIBLE",
      category: "validation",
      message: "O Mercado Livre rejeitou o desconto informado para este anúncio.",
      retryable: false,
      recommendedAction: "adjust_price",
    },
  },
  {
    patterns: ["fidelidade precisa ser menor", "final_price_too_high_loyalty"],
    failure: {
      code: "LOYALTY_PRICE_INVALID",
      category: "validation",
      message: "O preço com fidelidade precisa ser menor que o preço promocional principal.",
      retryable: false,
      recommendedAction: "adjust_price",
    },
  },
  {
    patterns: ["automação de preço", "preço automatizado"],
    failure: {
      code: "PRICE_AUTOMATION_ENABLED",
      category: "listing_state",
      message: "O anúncio está com automação de preço ativa no Mercado Livre.",
      retryable: false,
      recommendedAction: "disable_price_automation",
    },
  },
  {
    patterns: ["possui variações", "possui variacoes"],
    failure: {
      code: "VARIATIONS_NOT_SUPPORTED",
      category: "listing_state",
      message: "Esta alteração de preço ainda não suporta anúncios com variações.",
      retryable: false,
      recommendedAction: "review_variations",
    },
  },
  {
    patterns: ["promotion status is not valid (deleted)", "campaign finished", "foi removida no mercado livre"],
    failure: {
      code: "CAMPAIGN_DELETED_OR_FINISHED",
      category: "campaign_state",
      message: "A campanha foi removida ou encerrada no Mercado Livre antes do fim do processamento.",
      retryable: false,
      recommendedAction: "open_campaign",
    },
  },
  {
    patterns: ["conta inativa", "token inválido", "token invalido", "aguardando ação do lojista"],
    failure: {
      code: "ACCOUNT_INACTIVE_OR_TOKEN_INVALID",
      category: "account",
      message: "A conta precisa ser reconectada ou regularizada antes de continuar.",
      retryable: false,
      recommendedAction: "reconnect_account",
    },
  },
  {
    patterns: ["não encontrado", "nao encontrado", "not found", "listing closed"],
    failure: {
      code: "LISTING_NOT_FOUND_OR_CLOSED",
      category: "not_found",
      message: "O anúncio não está mais disponível para receber a promoção.",
      retryable: false,
      recommendedAction: "review_listing",
    },
  },
  {
    patterns: ["rate limit", "temporarily unavailable", "timeout", "econnreset", "service unavailable"],
    failure: {
      code: "TRANSIENT_PROVIDER",
      category: "transient",
      message: "O marketplace ficou temporariamente indisponível durante esta operação.",
      retryable: true,
      recommendedAction: "retry_operation",
    },
  },
];

const STAGE_FALLBACKS: Record<
  PromotionMutationFailureStageValue,
  PromotionMutationFailureView
> = {
  queue: {
    code: "QUEUE_PROCESSING_FAILED",
    category: "transient",
    message: "A solicitação foi registrada, mas a fila não conseguiu iniciar o processamento.",
    retryable: true,
    recommendedAction: "retry_operation",
  },
  account_validation: {
    code: "ACCOUNT_VALIDATION_FAILED",
    category: "account",
    message: "Não foi possível validar a conta antes de iniciar a campanha.",
    retryable: false,
    recommendedAction: "reconnect_account",
  },
  campaign_creation: {
    code: "CAMPAIGN_CREATION_REJECTED",
    category: "provider",
    message: "O Mercado Livre recusou a criação da campanha.",
    retryable: false,
    recommendedAction: "contact_support",
  },
  item_application: {
    code: "ITEM_APPLICATION_INTERRUPTED",
    category: "provider",
    message: "O envio dos anúncios foi interrompido antes de terminar.",
    retryable: false,
    recommendedAction: "review_failed_items",
  },
  final_sync: {
    code: "FINAL_SYNC_FAILED",
    category: "transient",
    message: "A campanha foi enviada, mas a conferência final não terminou.",
    retryable: true,
    recommendedAction: "retry_operation",
  },
};

export function presentPromotionMutationFailure(
  error: string | null | undefined,
  context: { stage?: PromotionMutationFailureStageValue | null } = {},
): PromotionMutationFailureView | null {
  const normalized = error?.trim().toLowerCase();
  if (!normalized) {
    return context.stage ? STAGE_FALLBACKS[context.stage] : null;
  }

  const known = KNOWN_FAILURES.find(({ patterns }) =>
    patterns.some((pattern) => normalized.includes(pattern)),
  );
  if (known) return known.failure;

  if (context.stage) return STAGE_FALLBACKS[context.stage];

  return {
    code: "PROVIDER_REJECTED",
    category: "provider",
    message: "O marketplace não aceitou esta operação. Revise os dados e tente novamente.",
    retryable: false,
    recommendedAction: "contact_support",
  };
}
