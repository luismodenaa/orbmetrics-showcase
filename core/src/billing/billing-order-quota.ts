import { formatInTimeZone, fromZonedTime } from "date-fns-tz";

/** Mês civil de São Paulo: a operação é exclusivamente brasileira (decisão de produto de 11/11/2026). */
export const BILLING_ORDER_QUOTA_TIMEZONE = "America/Sao_Paulo";

/**
 * NOT_ACTIVE: o contrato não tem limite (ilimitado, legado ou BETA), nada a medir.
 * NOT_READY: há limite, mas a medição do mês ainda não está pronta (backfill incompleto ou repositório ausente);
 *   `used` nunca é inventado como 0 e o acesso ao produto fica indisponível de forma transitória (`unavailable`),
 *   sem afirmar que a cota foi excedida e sem tocar a coleta.
 * ACTIVE: há limite e a medição do mês está pronta.
 */
export type BillingOrderQuotaMetering = "NOT_ACTIVE" | "NOT_READY" | "ACTIVE";

/**
 * Contrato de cota de pedidos devolvido em BillingAccess.
 * `blocked` (cota excedida) e `unavailable` (medição ainda não pronta) bloqueiam o acesso ao produto, nunca a coleta
 * de pedidos. Só `blocked` é uma afirmação sobre consumo; `unavailable` é um estado temporário do sistema.
 */
export type BillingOrderQuota = {
  limit: number | null;
  used: number | null;
  remaining: number | null;
  periodKey: string;
  resetsAt: Date;
  metering: BillingOrderQuotaMetering;
  blocked: boolean;
  unavailable: boolean;
  /** Fim da degustação de 15 dias, só enquanto vigente; dentro dela a cota informa o consumo mas não bloqueia. */
  trialEndsAt: Date | null;
};

/** Degustação única do Free: 15 períodos de 24 horas contados da primeira conexão do owner. */
export const FREE_ORDER_QUOTA_TRIAL_DAYS = 15;

export function freeOrderQuotaTrialEndsAt(firstConnectedAt: Date | null | undefined): Date | null {
  return firstConnectedAt
    ? new Date(firstConnectedAt.getTime() + FREE_ORDER_QUOTA_TRIAL_DAYS * 24 * 60 * 60 * 1000)
    : null;
}

/** Medição lida do livro-razão: pedidos contados no mês e se a medição do mês está pronta. */
export type OrderQuotaUsage = { used: number; ready: boolean };

/** Competência (yyyy-MM) do mês civil de São Paulo em que o instante cai. */
export function orderQuotaPeriodKeyOf(instant: Date): string {
  return formatInTimeZone(instant, BILLING_ORDER_QUOTA_TIMEZONE, "yyyy-MM");
}

function nextPeriodKey(periodKey: string): string {
  const [year, month] = periodKey.split("-").map(Number);
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  return `${nextYear}-${String(nextMonth).padStart(2, "0")}`;
}

/** Limites UTC do mês civil de São Paulo da competência: [from, to). Sem offset fixo. */
export function orderQuotaPeriodBounds(periodKey: string): { from: Date; to: Date } {
  const at = (key: string) =>
    fromZonedTime(`${key}-01T00:00:00`, BILLING_ORDER_QUOTA_TIMEZONE);
  return { from: at(periodKey), to: at(nextPeriodKey(periodKey)) };
}

export function orderQuotaPeriod(now: Date): { periodKey: string; resetsAt: Date } {
  const periodKey = orderQuotaPeriodKeyOf(now);
  return { periodKey, resetsAt: orderQuotaPeriodBounds(periodKey).to };
}

/**
 * O último pedido do limite é permitido; o seguinte (limite + 1) bloqueia. Ilimitado nunca bloqueia. Contrato com limite
 * e medição ausente ou incompleta não prova consumo: nunca devolve `used` e fica `unavailable` (acesso negado de
 * forma transitória, nunca liberado por falta de prova).
 */
export function evaluateOrderQuota(input: {
  limit: number | null;
  usage?: OrderQuotaUsage | null;
  now: Date;
  trialEndsAt?: Date | null;
}): BillingOrderQuota {
  const { periodKey, resetsAt } = orderQuotaPeriod(input.now);
  const { limit } = input;
  const trialEndsAt =
    input.trialEndsAt && input.trialEndsAt.getTime() > input.now.getTime() ? input.trialEndsAt : null;
  if (limit === null) {
    return {
      limit,
      used: null,
      remaining: null,
      periodKey,
      resetsAt,
      metering: "NOT_ACTIVE",
      blocked: false,
      unavailable: false,
      trialEndsAt,
    };
  }
  if (!input.usage || !input.usage.ready) {
    return {
      limit,
      used: null,
      remaining: null,
      periodKey,
      resetsAt,
      metering: "NOT_READY",
      blocked: false,
      unavailable: trialEndsAt === null,
      trialEndsAt,
    };
  }
  const { used } = input.usage;
  return {
    limit,
    used,
    remaining: Math.max(0, limit - used),
    periodKey,
    resetsAt,
    metering: "ACTIVE",
    blocked: used > limit && trialEndsAt === null,
    unavailable: false,
    trialEndsAt,
  };
}
