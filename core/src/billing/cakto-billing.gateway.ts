import {
  BadGatewayException,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type {
  CaktoBillingCycle,
  CaktoOrderDetails,
  CaktoSubscriptionDetails,
  ICaktoBillingGateway,
} from "./interfaces/i-cakto-billing.gateway";

const DEFAULT_CAKTO_API_BASE_URL = "https://api.cakto.com.br";
const CAKTO_REQUEST_TIMEOUT_MS = 10_000;
const TOKEN_EXPIRY_SAFETY_MS = 60_000;

type CaktoTokenResponse = {
  access_token?: unknown;
  expires_in?: unknown;
};

@Injectable()
export class CaktoBillingGateway implements ICaktoBillingGateway {
  private accessToken: string | null = null;
  private accessTokenExpiresAt = 0;
  private tokenRequest: Promise<string> | null = null;

  isConfigured(): boolean {
    return Boolean(
      process.env.CAKTO_CLIENT_ID?.trim() &&
        process.env.CAKTO_CLIENT_SECRET?.trim(),
    );
  }

  async retrieveOrder(orderId: string): Promise<CaktoOrderDetails> {
    const data = await this.request<Record<string, unknown>>(
      `/public_api/orders/${encodeURIComponent(orderId)}/`,
    );
    const subscription = this.recordValue(data.subscription);
    const customer = this.recordValue(data.customer);
    const offer = this.recordValue(data.offer);
    return {
      id: this.stringOrNumberValue(data.id) ?? orderId,
      status: this.stringOrNumberValue(data.status) ?? "unknown",
      amount:
        this.decimalAmount(data.amount) ?? this.decimalAmount(data.total_amount),
      paymentMethod: this.paymentMethodValue(
        data.paymentMethod ?? data.payment_method,
      ),
      paidAt:
        this.stringOrNumberValue(data.paidAt) ??
        this.stringOrNumberValue(data.paid_at),
      refundedAt:
        this.stringOrNumberValue(data.refundedAt) ??
        this.stringOrNumberValue(data.refunded_at),
      chargedbackAt:
        this.stringOrNumberValue(data.chargedbackAt) ??
        this.stringOrNumberValue(data.chargebackAt) ??
        this.stringOrNumberValue(data.chargeback_at),
      canceledAt:
        this.stringOrNumberValue(data.canceledAt) ??
        this.stringOrNumberValue(data.canceled_at),
      updatedAt:
        this.stringOrNumberValue(data.updatedAt) ??
        this.stringOrNumberValue(data.updated_at),
      subscriptionId:
        this.stringOrNumberValue(data.subscription) ??
        this.stringOrNumberValue(subscription?.id),
      checkoutReference: this.stringOrNumberValue(data.sck),
      customerName: this.stringOrNumberValue(customer?.name),
      customerEmail: this.stringOrNumberValue(customer?.email),
      offerId:
        this.stringOrNumberValue(data.offer) ??
        this.stringOrNumberValue(offer?.id),
    };
  }

  async refundOrder(orderId: string): Promise<void> {
    await this.request(
      `/public_api/orders/${encodeURIComponent(orderId)}/refund/`,
      { method: "POST", acceptAlreadyRefunded: true },
    );
  }

  async retrieveSubscription(
    subscriptionId: string,
  ): Promise<CaktoSubscriptionDetails> {
    const data = await this.request<Record<string, unknown>>(
      `/public_api/subscriptions/${encodeURIComponent(subscriptionId)}/`,
    );
    return {
      id: this.stringValue(data.id) ?? subscriptionId,
      status: this.stringValue(data.status) ?? "unknown",
      amount: this.decimalAmount(data.amount) ?? "0",
      paymentMethod: this.paymentMethodValue(data.paymentMethod),
      nextPaymentDate: this.stringValue(data.next_payment_date),
      paidPaymentsQuantity: this.numberValue(data.paid_payments_quantity),
      canceledAt:
        this.stringValue(data.canceledAt) ?? this.stringValue(data.canceled_at),
      updatedAt:
        this.stringValue(data.updatedAt) ?? this.stringValue(data.updated_at),
    };
  }

  async listBillingCycles(subscriptionId: string): Promise<CaktoBillingCycle[]> {
    const data = await this.request<Record<string, unknown>>(
      `/public_api/subscriptions/${encodeURIComponent(subscriptionId)}/billing-cycles/`,
    );
    const results = Array.isArray(data.results) ? data.results : [];
    return results.slice(0, 24).flatMap((entry) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
      const cycle = entry as Record<string, unknown>;
      const id = this.stringValue(cycle.id);
      const dueDate = this.stringValue(cycle.due_date);
      if (!id || !dueDate) return [];
      return [
        {
          id,
          cycleNumber: this.numberValue(cycle.cycle_number),
          dueDate,
          amount: this.decimalAmount(cycle.amount) ?? "0",
          status: this.stringValue(cycle.status) ?? "unknown",
          totalAttempts: this.numberValue(cycle.total_attempts),
          completedAt: this.stringValue(cycle.completed_at),
        },
      ];
    });
  }

  async changePlan(subscriptionId: string, offerId: string): Promise<void> {
    await this.request(
      `/public_api/subscriptions/${encodeURIComponent(subscriptionId)}/`,
      { method: "PUT", body: { offer: offerId } },
    );
  }

  async changePaymentMethod(
    subscriptionId: string,
    paymentMethod: "credit_card" | "pix",
  ): Promise<void> {
    await this.request(
      `/public_api/subscriptions/${encodeURIComponent(subscriptionId)}/change-payment-method/`,
      { method: "POST", body: { payment_method: paymentMethod } },
    );
  }

  async cancelSubscription(subscriptionId: string): Promise<void> {
    const path = `/public_api/subscriptions/${encodeURIComponent(subscriptionId)}/cancel/`;
    await this.request(path, {
      method: "POST",
      acceptAlreadyCanceled: true,
      acceptNotFound: true,
    });
  }

  private async request<T = Record<string, unknown>>(
    path: string,
    options: {
      method?: "GET" | "POST" | "PUT";
      body?: Record<string, unknown>;
      acceptAlreadyCanceled?: boolean;
      acceptAlreadyRefunded?: boolean;
      acceptNotFound?: boolean;
    } = {},
    retryUnauthorized = true,
  ): Promise<T> {
    const token = await this.getAccessToken();
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl()}${path}`, {
        method: options.method ?? "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          ...(options.body ? { "Content-Type": "application/json" } : {}),
        },
        body: options.body ? JSON.stringify(options.body) : undefined,
        signal: AbortSignal.timeout(CAKTO_REQUEST_TIMEOUT_MS),
      });
    } catch {
      throw new BadGatewayException("A Cakto não respondeu. Tente novamente em instantes.");
    }

    if (response.status === 401 && retryUnauthorized) {
      this.clearToken();
      return this.request<T>(path, options, false);
    }
    if (!response.ok) {
      const detail = await this.errorDetail(response);
      if (options.acceptNotFound && response.status === 404) {
        return {} as T;
      }
      if (
        options.acceptAlreadyCanceled &&
        response.status === 400 &&
        detail &&
        /j[aá] cancelad|already cancel/i.test(detail)
      ) {
        return {} as T;
      }
      if (
        options.acceptAlreadyRefunded &&
        response.status === 400 &&
        detail &&
        /reembolso (?:j[aá] )?(?:foi )?solicitado|j[aá].*reembols|refund (?:already|requested)/i.test(
          detail,
        )
      ) {
        return {} as T;
      }
      throw new BadGatewayException(this.errorMessage(response.status));
    }
    if (response.status === 204) return {} as T;
    return (await response.json()) as T;
  }

  private async getAccessToken(): Promise<string> {
    if (!this.isConfigured()) {
      throw new ServiceUnavailableException(
        "Gestão da assinatura indisponível: credenciais da Cakto não configuradas.",
      );
    }
    if (this.accessToken && Date.now() < this.accessTokenExpiresAt) {
      return this.accessToken;
    }
    if (this.tokenRequest) return this.tokenRequest;

    this.tokenRequest = this.authenticate();
    try {
      return await this.tokenRequest;
    } finally {
      this.tokenRequest = null;
    }
  }

  private async authenticate(): Promise<string> {
    const clientId = process.env.CAKTO_CLIENT_ID?.trim();
    const clientSecret = process.env.CAKTO_CLIENT_SECRET?.trim();
    if (!clientId || !clientSecret) {
      throw new ServiceUnavailableException(
        "Gestão da assinatura indisponível: credenciais da Cakto não configuradas.",
      );
    }

    let response: Response;
    try {
      response = await fetch(`${this.baseUrl()}/public_api/token/`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret }),
        signal: AbortSignal.timeout(CAKTO_REQUEST_TIMEOUT_MS),
      });
    } catch {
      throw new BadGatewayException("Não foi possível autenticar na Cakto.");
    }
    if (!response.ok) {
      throw new BadGatewayException(this.errorMessage(response.status));
    }
    const data = (await response.json()) as CaktoTokenResponse;
    const token = this.stringValue(data.access_token);
    if (!token) throw new BadGatewayException("A Cakto retornou um token inválido.");
    const expiresInSeconds = Math.max(120, this.numberValue(data.expires_in));
    this.accessToken = token;
    this.accessTokenExpiresAt =
      Date.now() + expiresInSeconds * 1_000 - TOKEN_EXPIRY_SAFETY_MS;
    return token;
  }

  private clearToken(): void {
    this.accessToken = null;
    this.accessTokenExpiresAt = 0;
  }

  private baseUrl(): string {
    return (
      process.env.CAKTO_API_BASE_URL?.trim().replace(/\/$/, "") ||
      DEFAULT_CAKTO_API_BASE_URL
    );
  }

  private paymentMethodValue(value: unknown): string | null {
    if (typeof value === "string") return value;
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const record = value as Record<string, unknown>;
    return (
      this.stringValue(record.type) ??
      this.stringValue(record.method) ??
      this.stringValue(record.name)
    );
  }

  private recordValue(value: unknown): Record<string, unknown> | null {
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  }

  private decimalAmount(value: unknown): string | null {
    if (typeof value === "number" && Number.isFinite(value)) {
      return new Prisma.Decimal(String(value)).toFixed();
    }
    const decimal = this.stringValue(value);
    return decimal && /^-?\d+(?:\.\d+)?$/.test(decimal) ? decimal : null;
  }

  private stringOrNumberValue(value: unknown): string | null {
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    return this.stringValue(value);
  }

  private stringValue(value: unknown): string | null {
    return typeof value === "string" && value.trim() ? value.trim() : null;
  }

  private numberValue(value: unknown): number {
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string") {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) return parsed;
    }
    return 0;
  }

  private async errorDetail(response: Response): Promise<string | null> {
    try {
      const data = (await response.json()) as Record<string, unknown>;
      return this.stringValue(data.detail) ?? this.stringValue(data.message);
    } catch {
      return null;
    }
  }

  private errorMessage(status: number): string {
    if (status === 401 || status === 403) {
      return "A Cakto recusou as credenciais ou os escopos da integração.";
    }
    if (status === 404) return "A assinatura não foi encontrada na Cakto.";
    if (status === 429) return "A Cakto limitou temporariamente as requisições.";
    if (status >= 500) return "A Cakto está temporariamente indisponível.";
    return `A Cakto recusou a operação (${status}).`;
  }
}
