import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ShippingCostEventDrawer } from "@/app/dashboard/gestao/fretes/_components/shipping-cost-event-drawer";
import type {
  ShippingCostChangeEvent,
  ShippingCostChangeEventDetail,
} from "@/lib/types/shipping-cost-monitoring";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const EVENT: ShippingCostChangeEvent = {
  id: "event-1",
  marketplace: "MERCADO_LIVRE",
  marketplaceAccountId: "account-1",
  externalItemId: "MLB123",
  itemTitle: "Suporte para monitor",
  itemSku: "SUP-01",
  logisticMode: "me2",
  logisticType: "cross_docking",
  systemStatus: "SUSPECTED",
  reviewStatus: "PENDING",
  detectedAt: "2026-09-10T12:00:00.000Z",
  previousCostCents: 665,
  currentCostCents: 695,
  differenceCents: 30,
  differencePercent: 4.5,
  estimatedMonthlyImpactCents: 300,
  causeHint: "PACKAGE_DIMENSIONS",
  previousPackage: {
    lengthMm: 100,
    widthMm: 100,
    heightMm: 50,
    weightGrams: 300,
  },
  currentPackage: {
    lengthMm: 120,
    widthMm: 100,
    heightMm: 50,
    weightGrams: 300,
  },
  evidenceCount: 1,
};

function detail(
  overrides: Partial<ShippingCostChangeEventDetail> = {},
): ShippingCostChangeEventDetail {
  return {
    ...EVENT,
    baselineSampleSize: 3,
    evidences: [
      {
        id: "evidence-1",
        role: "TRIGGER",
        saleAt: "2026-09-10T12:00:00.000Z",
        sellerCostCents: 695,
        orderExternalId: "ORDER-1",
        shipmentExternalId: "SHIPMENT-1",
        quantity: 1,
      },
    ],
    ...overrides,
  };
}

describe("ShippingCostEventDrawer", () => {
  it("explica a detecção separada da revisão e registra a conferência humana", async () => {
    const onReviewed = vi.fn();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ event: detail(), evidences: detail().evidences }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ reviewStatus: "VERIFIED" }),
      });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <ShippingCostEventDrawer
        event={EVENT}
        canWrite
        onClose={vi.fn()}
        onReviewed={onReviewed}
      />,
    );

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByText("Detecção automática")).toBeTruthy();
    expect(screen.getByText(/aguarda outra venda compatível/i)).toBeTruthy();
    expect(screen.getByText(/registra sua conferência/i)).toBeTruthy();
    expect(await screen.findByText("Levantou a suspeita")).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Marcar como verificada" }),
    );

    await waitFor(() => expect(onReviewed).toHaveBeenCalledWith("VERIFIED"));
    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/shipping-cost-monitoring/events/event-1/review-status",
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({ reviewStatus: "VERIFIED" }),
      }),
    );
    expect(screen.getByText("Revisão: Verificada")).toBeTruthy();
  });

  it("mantém suporte somente leitura e fecha pelo drawer compartilhado", async () => {
    const onClose = vi.fn();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () =>
          detail({
            systemStatus: "CONFIRMED",
            confirmedAt: "2026-09-11T12:00:00.000Z",
          }),
      }),
    );
    render(
      <ShippingCostEventDrawer
        event={{ ...EVENT, systemStatus: "CONFIRMED" }}
        canWrite={false}
        onClose={onClose}
        onReviewed={vi.fn()}
      />,
    );

    expect(
      await screen.findByText(/custo se repetiu em vendas distintas/i),
    ).toBeTruthy();
    expect(screen.getByText(/consultar, mas não alterar/i)).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Marcar como verificada" }),
    ).toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });

  it("expõe falha de detalhe, tenta novamente e não habilita mutação durante erro", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        json: async () => ({ message: "Falha ao buscar evidências" }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => detail({ systemStatus: "DISMISSED", evidences: [] }),
      });
    vi.stubGlobal("fetch", fetchMock);
    render(
      <ShippingCostEventDrawer
        event={EVENT}
        canWrite
        onClose={vi.fn()}
        onReviewed={vi.fn()}
      />,
    );

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Falha ao buscar evidências",
    );
    expect(
      screen.getByRole<HTMLButtonElement>("button", {
        name: "Marcar como verificada",
      }).disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Recarregar" }));
    expect(
      await screen.findByText(/suspeita foi descartada automaticamente/i),
    ).toBeTruthy();
    expect(screen.getByText(/Ainda não há evidências detalhadas/)).toBeTruthy();
  });

  it("mantém o erro da revisão junto das ações e permite ignorar", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => detail() })
      .mockResolvedValueOnce({
        ok: false,
        json: async () => ({ message: "Revisão indisponível" }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ reviewStatus: "IGNORED" }),
      });
    vi.stubGlobal("fetch", fetchMock);
    const onReviewed = vi.fn();
    render(
      <ShippingCostEventDrawer
        event={EVENT}
        canWrite
        onClose={vi.fn()}
        onReviewed={onReviewed}
      />,
    );
    await screen.findByText("Levantou a suspeita");

    fireEvent.click(
      screen.getByRole("button", { name: "Marcar como verificada" }),
    );
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Revisão indisponível",
    );
    fireEvent.click(screen.getByRole("button", { name: "Ignorar revisão" }));
    await waitFor(() => expect(onReviewed).toHaveBeenCalledWith("IGNORED"));
    expect(screen.getByText("Revisão: Ignorada")).toBeTruthy();
  });

  it("reabre uma revisão concluída e identifica a origem das medições", async () => {
    const reviewedEvent = { ...EVENT, reviewStatus: "VERIFIED" as const };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () =>
          detail({
            reviewStatus: "VERIFIED",
            itemPermalink: "https://produto.mercadolivre.com.br/MLB123",
            variationKey: "COLOR_BLUE",
            previousPackage: {
              ...EVENT.previousPackage,
              source: "SHIPMENT_REPORTED",
              observedAt: "2026-09-09T12:00:00.000Z",
            },
          }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ reviewStatus: "PENDING" }),
      });
    const onReviewed = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    render(
      <ShippingCostEventDrawer
        event={reviewedEvent}
        canWrite
        onClose={vi.fn()}
        onReviewed={onReviewed}
      />,
    );

    expect(await screen.findByText(/Dados do envio/)).toBeTruthy();
    expect(screen.queryByText(/shipment reported/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reabrir revisão" }));
    await waitFor(() => expect(onReviewed).toHaveBeenCalledWith("PENDING"));
    expect(screen.getByText("Revisão: Pendente")).toBeTruthy();
  });

  it("descarta resposta de revisão concluída depois que o drawer fecha", async () => {
    let finishMutation: ((value: unknown) => void) | undefined;
    const mutation = new Promise((resolve) => {
      finishMutation = resolve;
    });
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce({ ok: true, json: async () => detail() })
        .mockReturnValueOnce(mutation),
    );
    const onReviewed = vi.fn();
    const view = render(
      <ShippingCostEventDrawer
        event={EVENT}
        canWrite
        onClose={vi.fn()}
        onReviewed={onReviewed}
      />,
    );
    await screen.findByText("Levantou a suspeita");
    fireEvent.click(
      screen.getByRole("button", { name: "Marcar como verificada" }),
    );
    view.unmount();
    finishMutation?.({
      ok: true,
      json: async () => ({ reviewStatus: "VERIFIED" }),
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(onReviewed).not.toHaveBeenCalled();
  });

  it("ignora erro assíncrono de revisão depois do fechamento", async () => {
    let failMutation: ((reason: unknown) => void) | undefined;
    const mutation = new Promise((_resolve, reject) => {
      failMutation = reject;
    });
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce({ ok: true, json: async () => detail() })
        .mockReturnValueOnce(mutation),
    );
    const view = render(
      <ShippingCostEventDrawer
        event={EVENT}
        canWrite
        onClose={vi.fn()}
        onReviewed={vi.fn()}
      />,
    );
    await screen.findByText("Levantou a suspeita");
    fireEvent.click(screen.getByRole("button", { name: "Ignorar revisão" }));
    view.unmount();
    failMutation?.(new Error("closed"));
    await Promise.resolve();
    await Promise.resolve();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
