import { describe, expect, it } from "vitest";
import {
  shouldRedirectToSubscription,
  SubscriptionRedirectCoordinator,
} from "../../../../apps/web/lib/subscription-access-navigation";

describe("redirecionamento por assinatura expirada", () => {
  it("redireciona um 402 recebido fora da gestão de assinatura", () => {
    expect(shouldRedirectToSubscription(402, "/dashboard")).toBe(true);
  });

  it("não redireciona novamente quando o usuário já está na gestão de assinatura", () => {
    expect(
      shouldRedirectToSubscription(402, "/dashboard/subscription"),
    ).toBe(false);
    expect(
      shouldRedirectToSubscription(402, "/dashboard/subscription/"),
    ).toBe(false);
  });

  it("mantém suporte e configurações acessíveis durante o bloqueio", () => {
    expect(
      shouldRedirectToSubscription(402, "/dashboard/settings"),
    ).toBe(false);
    expect(
      shouldRedirectToSubscription(402, "/dashboard/suporte"),
    ).toBe(false);
    expect(
      shouldRedirectToSubscription(402, "/dashboard/suporte/ticket-1"),
    ).toBe(false);
  });

  it("ignora respostas que não representam assinatura expirada", () => {
    expect(shouldRedirectToSubscription(401, "/dashboard")).toBe(false);
    expect(shouldRedirectToSubscription(429, "/dashboard")).toBe(false);
    expect(shouldRedirectToSubscription(200, "/dashboard")).toBe(false);
  });

  it("aceita somente uma navegação enquanto a rota de assinatura ainda não montou", () => {
    const coordinator = new SubscriptionRedirectCoordinator();

    expect(coordinator.claim(402, "/dashboard")).toBe(true);
    expect(coordinator.claim(402, "/dashboard")).toBe(false);
    expect(coordinator.claim(402, "/dashboard")).toBe(false);

    coordinator.settle("/dashboard/subscription");

    expect(coordinator.claim(402, "/dashboard/subscription")).toBe(false);
  });
});
