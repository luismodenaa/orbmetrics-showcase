import { describe, expect, it, vi } from "vitest";

import {
  importProductCosts,
  type CostImportItem,
} from "@/app/dashboard/products/_lib/import-product-costs";

function makeItems(count: number): CostImportItem[] {
  return Array.from({ length: count }, (_, index) => ({
    externalId: `MLB-${index}-${"x".repeat(100)}`,
    marketplace: "MERCADO_LIVRE",
    marketplaceAccountId: "account-1",
    cost: index,
  }));
}

describe("importação de custos por planilha", () => {
  it("envia uma planilha maior que 100 KiB em lotes sequenciais abaixo do limite da API", async () => {
    const items = makeItems(1_000);
    const sent: CostImportItem[] = [];
    let inFlight = 0;
    const fetchMock = vi.fn(async (_url: string, options: RequestInit) => {
      expect(inFlight).toBe(0);
      inFlight += 1;
      const body = String(options.body);
      expect(new TextEncoder().encode(body).byteLength).toBeLessThanOrEqual(64 * 1024);
      const batch = (JSON.parse(body) as { items: CostImportItem[] }).items;
      expect(batch.length).toBeLessThanOrEqual(50);
      sent.push(...batch);
      await Promise.resolve();
      inFlight -= 1;
      return { ok: true } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      const result = await importProductCosts(items);
      expect(result).toEqual({ processedCount: items.length });
      expect(fetchMock).toHaveBeenCalledTimes(20);
      expect(sent).toEqual(items);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("interrompe no lote com falha e informa quantas linhas já foram processadas", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({
        ok: false,
        json: async () => ({ message: "Limite excedido" }),
      });
    vi.stubGlobal("fetch", fetchMock);

    try {
      expect(await importProductCosts(makeItems(55))).toEqual({
        processedCount: 50,
        error: "Limite excedido",
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("rejeita uma linha maior que o limite antes de enviar qualquer lote", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    try {
      const result = await importProductCosts([
        { ...makeItems(1)[0], externalId: "x".repeat(70 * 1024) },
      ]);
      expect(result.processedCount).toBe(0);
      expect(result.error).toBeTruthy();
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("divide pelo tamanho em bytes mesmo antes de atingir 50 linhas", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);

    try {
      const items = makeItems(2).map((item) => ({
        ...item,
        externalId: `á${"x".repeat(36 * 1024)}`,
      }));
      expect(await importProductCosts(items)).toEqual({ processedCount: 2 });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("preserva o progresso ao perder a conexão depois de um lote", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true })
      .mockRejectedValueOnce(new Error("offline"));
    vi.stubGlobal("fetch", fetchMock);
    const onProgress = vi.fn();

    try {
      expect(await importProductCosts(makeItems(55), onProgress)).toEqual({
        processedCount: 50,
        error: "Falha de conexão durante a importação.",
      });
      expect(onProgress).toHaveBeenCalledExactlyOnceWith(50);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("permite reenviar a planilha inteira após resposta ambígua de um lote", async () => {
    const items = makeItems(55);
    const sent: string[][] = [];
    const fetchMock = vi.fn(async (_url: string, options: RequestInit) => {
      const batch = (JSON.parse(String(options.body)) as { items: CostImportItem[] }).items;
      sent.push(batch.map((item) => item.externalId));
      if (sent.length === 2) throw new Error("conexão perdida após gravação");
      return { ok: true } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      expect(await importProductCosts(items)).toEqual({
        processedCount: 50,
        error: "Falha de conexão durante a importação.",
      });
      expect(await importProductCosts(items)).toEqual({ processedCount: 55 });
      expect(sent.map((batch) => batch.length)).toEqual([50, 5, 50, 5]);
      expect(sent[2]).toEqual(sent[0]);
      expect(sent[3]).toEqual(sent[1]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("não envia requisições quando não há linhas", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    try {
      expect(await importProductCosts([])).toEqual({ processedCount: 0 });
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("usa uma mensagem segura quando a API não devolve detalhes legíveis", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        json: async () => ({ error: "Bad Request" }),
      }),
    );
    try {
      expect(await importProductCosts(makeItems(1))).toEqual({
        processedCount: 0,
        error: "Não foi possível importar os custos. Tente novamente.",
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("não mostra uma mensagem vazia devolvida pela API", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        json: async () => ({ message: "   " }),
      }),
    );
    try {
      expect(await importProductCosts(makeItems(1))).toEqual({
        processedCount: 0,
        error: "Não foi possível importar os custos. Tente novamente.",
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
