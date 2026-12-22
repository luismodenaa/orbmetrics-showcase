import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AdsLiveCostDrawer } from "@/app/dashboard/_components/ads-live-cost-drawer";
import type { AdsLiveCostResponse } from "@/lib/types/ads";

vi.mock("recharts", () => ({
  ResponsiveContainer: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  LineChart: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  CartesianGrid: () => null,
  Line: () => null,
  Tooltip: ({
    formatter,
    labelFormatter,
  }: {
    formatter?: (value: number) => unknown;
    labelFormatter?: (value: string) => unknown;
  }) => {
    formatter?.(1000);
    labelFormatter?.("10:00");
    return null;
  },
  XAxis: () => null,
  YAxis: ({ tickFormatter }: { tickFormatter?: (value: number) => unknown }) => {
    tickFormatter?.(1_000_000);
    tickFormatter?.(1_000);
    tickFormatter?.(10);
    return null;
  },
}));

function liveCost(overrides: Partial<AdsLiveCostResponse> = {}): AdsLiveCostResponse {
  return {
    mode: "intraday_cumulative",
    hasData: true,
    amount: 78.5,
    currency: "BRL",
    capturedAt: "2026-08-25T14:00:00.000Z",
    sourceDate: "2026-08-25",
    freshness: "current",
    coverage: {
      expectedAccounts: 1,
      successfulAccounts: 1,
      failedAccounts: 0,
      unsupportedAccounts: 0,
    },
    updateIntervalMinutes: 1,
    disclaimer: "Dado intradiário atualizado por hora.",
    history: [
      {
        bucketStart: "2026-08-25T13:00:00.000Z",
        amount: 50,
        currency: "BRL",
        breakdown: [],
      },
      {
        bucketStart: "2026-08-25T14:00:00.000Z",
        amount: 78.5,
        currency: "BRL",
        breakdown: [],
      },
    ],
    currencyBreakdown: [{ currency: "BRL", amount: 78.5, accountCount: 1 }],
    ...overrides,
  };
}

describe("AdsLiveCostDrawer", () => {
  let visibility = "visible";
  let originalVisibility: PropertyDescriptor | undefined;

  beforeEach(() => {
    visibility = "visible";
    originalVisibility = Object.getOwnPropertyDescriptor(document, "visibilityState");
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => visibility,
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    if (originalVisibility) Object.defineProperty(document, "visibilityState", originalVisibility);
  });

  it("usa o Drawer acessível, fecha com Escape e devolve foco ao gatilho", async () => {
    render(<AdsLiveCostDrawer initialLiveCost={liveCost()} />);
    const trigger = screen.getByRole("button", { name: /Gasto Ads hoje/i });
    trigger.focus();
    fireEvent.click(trigger);

    expect(await screen.findByRole("dialog")).not.toBeNull();
    expect(screen.getByRole("heading", { name: "Gasto Ads hoje" })).not.toBeNull();
    expect(screen.getAllByText("Atualizado por hora", { exact: false }).length).toBeGreaterThan(0);
    expect(screen.getByText("Valores acumulados de gasto de Ads por horário")).not.toBeNull();

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("não apresenta zero quando o marketplace não oferece a captura", async () => {
    render(
      <AdsLiveCostDrawer
        initialLiveCost={liveCost({
          hasData: false,
          amount: null,
          currency: null,
          freshness: "unavailable",
          coverage: {
            expectedAccounts: 1,
            successfulAccounts: 0,
            failedAccounts: 0,
            unsupportedAccounts: 1,
          },
          history: [],
          currencyBreakdown: [],
        })}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Gasto Ads hoje/i }));
    expect(await screen.findByText("Gasto intradiário indisponível neste escopo")).not.toBeNull();
    expect(screen.queryByText(/R\$\s*0/)).toBeNull();
  });

  it("distingue uma captura ainda vazia de um escopo sem suporte", async () => {
    render(
      <AdsLiveCostDrawer
        initialLiveCost={liveCost({
          hasData: false,
          amount: null,
          currency: null,
          freshness: "unavailable",
          coverage: {
            expectedAccounts: 1,
            successfulAccounts: 0,
            failedAccounts: 1,
            unsupportedAccounts: 0,
          },
          history: [],
          currencyBreakdown: [],
        })}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Gasto Ads hoje/i }));
    expect(await screen.findByText("Ainda não há capturas de hoje")).not.toBeNull();
    expect(screen.getByText(/primeira captura aparecerá/i)).not.toBeNull();
  });

  it("expõe loading, erro e retry sem substituir ausência por zero", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 502, json: async () => ({}) })
      .mockResolvedValueOnce({ ok: true, json: async () => liveCost() });
    vi.stubGlobal("fetch", fetchMock);

    render(<AdsLiveCostDrawer initialLiveCost={null} />);
    fireEvent.click(screen.getByRole("button", { name: /Gasto Ads hoje/i }));
    expect(screen.getByLabelText("Carregando gasto de Ads de hoje")).not.toBeNull();

    expect(await screen.findByRole("alert")).not.toBeNull();
    expect(screen.getByText("Falha ao carregar o gasto")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));

    expect((await screen.findAllByText(/R\$\s*78,50/)).length).toBeGreaterThan(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("separa moedas e descreve cobertura parcial sem total agregado", async () => {
    render(
      <AdsLiveCostDrawer
        initialLiveCost={liveCost({
          amount: null,
          currency: null,
          freshness: "partial",
          coverage: {
            expectedAccounts: 4,
            successfulAccounts: 2,
            failedAccounts: 1,
            unsupportedAccounts: 1,
          },
          currencyBreakdown: [
            { currency: "BRL", amount: 78.5, accountCount: 1 },
            { currency: "USD", amount: 12, accountCount: 1 },
          ],
        })}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Gasto Ads hoje/i }));
    expect(await screen.findByText("Gasto por moeda")).not.toBeNull();
    expect(screen.getByText("Cobertura parcial")).not.toBeNull();
    expect(screen.getByText("Série indisponível para este recorte.")).not.toBeNull();
    expect(screen.getByText("Com falha")).not.toBeNull();
    expect(screen.getByText(/US\$\s*12,00|USD\s*12,00/)).not.toBeNull();
  });

  it("identifica captura stale e descreve uma série com um único ponto", async () => {
    render(
      <AdsLiveCostDrawer
        initialLiveCost={liveCost({
          freshness: "stale",
          capturedAt: "inválido",
          sourceDate: "origem-legada",
          history: [
            {
              bucketStart: "2026-08-25T14:00:00.000Z",
              amount: 78.5,
              currency: "BRL",
              breakdown: [],
            },
          ],
        })}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Gasto Ads hoje/i }));
    expect(await screen.findByText("Atualização atrasada")).not.toBeNull();
    const dialog = screen.getByRole("dialog");
    expect(
      Array.from(dialog.querySelectorAll("span")).some(
        (node) => node.textContent === "Capturado em Sem captura disponível",
      ),
    ).toBe(true);
    expect(screen.getByText("Origem: origem-legada")).not.toBeNull();
    expect(screen.getByText(/acumulados às/)).not.toBeNull();
  });

  it("mantém fallback legível para moeda e horário inválidos", async () => {
    render(
      <AdsLiveCostDrawer
        initialLiveCost={liveCost({
          amount: 12.5,
          currency: "MOEDA_INVALIDA",
          sourceDate: null,
          history: [
            {
              bucketStart: "horário-inválido",
              amount: 12.5,
              currency: "MOEDA_INVALIDA",
              breakdown: [],
            },
          ],
          currencyBreakdown: [
            { currency: "MOEDA_INVALIDA", amount: 12.5, accountCount: 1 },
          ],
        })}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Gasto Ads hoje/i }));
    expect((await screen.findAllByText(/MOEDA_INVALIDA 12,50/)).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Horário indisponível").length).toBeGreaterThan(0);
    expect(screen.getByText("Origem: Data de origem indisponível")).not.toBeNull();
  });

  it("faz polling só aberto e visível e aborta a requisição ao fechar", async () => {
    vi.useFakeTimers();
    const signals: AbortSignal[] = [];
    let pendingRequestStarted = false;
    const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
      if (init?.signal) signals.push(init.signal);
      if (signals.length < 3) {
        return Promise.resolve({ ok: true, json: async () => liveCost() });
      }
      pendingRequestStarted = true;
      return new Promise<Response>(() => undefined);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<AdsLiveCostDrawer initialLiveCost={liveCost()} marketplace="SHOPEE" />);
    fireEvent.click(screen.getByRole("button", { name: /Gasto Ads hoje/i }));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("marketplace=SHOPEE");

    visibility = "hidden";
    fireEvent(document, new Event("visibilitychange"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(120_000);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    visibility = "visible";
    await act(async () => {
      fireEvent(document, new Event("visibilitychange"));
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(pendingRequestStarted).toBe(true);
    expect(signals[2]?.aborted).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Fechar detalhes" }));
    await act(async () => Promise.resolve());
    expect(signals[2]?.aborted).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(120_000);
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("aborta uma atualização pendente ao desmontar", async () => {
    let requestSignal: AbortSignal | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) => {
        requestSignal = init?.signal ?? undefined;
        return new Promise<Response>(() => undefined);
      }),
    );

    const view = render(<AdsLiveCostDrawer initialLiveCost={null} />);
    fireEvent.click(screen.getByRole("button", { name: /Gasto Ads hoje/i }));
    await waitFor(() => expect(requestSignal).toBeDefined());
    expect(requestSignal?.aborted).toBe(false);

    view.unmount();
    expect(requestSignal?.aborted).toBe(true);
  });
});
