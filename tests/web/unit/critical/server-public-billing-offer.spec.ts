import { afterEach, describe, expect, it, vi } from "vitest";
import { arePublicPlansV2Available } from "../../../../apps/web/lib/server-public-billing-offer";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("oferta pública conforme ativação persistida", () => {
  it("publica somente quando a API confirma explicitamente a oferta", async () => {
    vi.stubEnv("BACKEND_URL", "https://api.example.test");
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ plansV2Available: false }))
      .mockResolvedValueOnce(Response.json({ plansV2Available: true }))
      .mockResolvedValueOnce(Response.json({ plansV2Available: "true" }))
      .mockResolvedValueOnce(Response.json(null))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockRejectedValueOnce(new Error("conexão indisponível"));
    vi.stubGlobal("fetch", fetch);
    for (const available of [false, true, false, false, false, false]) {
      expect(await arePublicPlansV2Available()).toBe(available);
    }
    expect(fetch).toHaveBeenCalledWith("https://api.example.test/billing/public-offer", expect.objectContaining({ next: { revalidate: 60 } }));
  });

  it("mantém a oferta fechada sem configuração da API", async () => {
    vi.stubEnv("BACKEND_URL", undefined);
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    expect(await arePublicPlansV2Available()).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });
});
