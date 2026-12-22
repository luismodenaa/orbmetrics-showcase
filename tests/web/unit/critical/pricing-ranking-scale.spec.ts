import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { PRICING_PLANS as LANDING_PRICING_PLANS } from "../../../../apps/web/app/(marketing)/_lib/landing-content";
import { PRICING_CLIENT_PLANS } from "../../../../apps/web/app/pricing/_components/pricing-plans-client";
import {
  comparison,
  getPricingFaqs,
  getPricingJsonLd,
} from "../../../../apps/web/app/pricing/_lib/pricing-data";
import { PRICING_FEATURE_MATRIX } from "../../../../apps/web/lib/pricing-feature-matrix";

// Contrato alterado por decisão de produto (Luis, 11/11/2026): inteligência/pesquisa de mercado e ranqueamento
// saíram da oferta de todos os planos (antes eram exclusivos do Scale). Este spec garante a ausência e a
// consistência entre landing, /pricing, JSON-LD e textos públicos.
const retired = /intelig[eê]ncia de mercado|pesquisa de mercado|ranqueamento|posicionamento/i;

function section(content: string, heading: string, nextHeading: string): string {
  const start = content.indexOf(heading);
  const end = content.indexOf(nextHeading);
  if (start === -1 || end === -1 || end <= start) {
    throw new Error(`Seção inválida entre ${heading} e ${nextHeading}.`);
  }
  return content.slice(start, end);
}

describe("inteligência de mercado fora da oferta", () => {
  it("JSON-LD e perguntas só incluem o Free após a ativação e dispensam a promessa de trial", () => {
    expect(JSON.stringify(getPricingJsonLd(false))).not.toMatch(/Free|limite de pedidos|15 dias/i);
    expect(JSON.stringify(getPricingJsonLd(true))).toContain("50 pedidos por mês");
    expect(JSON.stringify(getPricingJsonLd(true))).not.toMatch(/15 dias/i);
  });
  it("não aparece na matriz nem na comparação de nenhum plano", () => {
    expect(PRICING_FEATURE_MATRIX.some((row) => retired.test(row.label))).toBe(false);
    expect(comparison.some((row) => retired.test(row.feature))).toBe(false);
  });

  it("não aparece nos cards da landing nem da página de preços, e os quatro planos existem", () => {
    expect(LANDING_PRICING_PLANS.map((plan) => plan.value)).toEqual(["FREE", "START", "PRO", "SCALE"]);
    expect(PRICING_CLIENT_PLANS.map((plan) => plan.value)).toEqual(["FREE", "START", "PRO", "SCALE"]);
    for (const plan of LANDING_PRICING_PLANS) {
      expect(plan.features.some((feature) => retired.test(feature.label))).toBe(false);
    }
    for (const plan of PRICING_CLIENT_PLANS) {
      expect(plan.features.some((feature) => retired.test(feature.label))).toBe(false);
    }
  });

  it("estoque e agente de IA aparecem só como em breve, nunca como recurso disponível", () => {
    const pro = PRICING_CLIENT_PLANS.find((plan) => plan.value === "PRO")!;
    const scale = PRICING_CLIENT_PLANS.find((plan) => plan.value === "SCALE")!;
    expect(pro.features).toContainEqual({ label: "Gestão de estoque", comingSoon: true });
    expect(scale.features).toContainEqual({ label: "Agente de IA integrado", comingSoon: true });
    for (const plan of PRICING_CLIENT_PLANS) {
      for (const feature of plan.features) {
        if (/estoque|agente de ia/i.test(feature.label)) expect(feature.comingSoon).toBe(true);
      }
    }
    expect(comparison.some((row) => /estoque|agente de ia/i.test(row.feature))).toBe(false);
  });

  it("não aparece no JSON-LD, nas perguntas, em pricing.txt nem em llms.txt", () => {
    const graph = getPricingJsonLd(true)["@graph"];
    expect(JSON.stringify(graph)).not.toMatch(retired);
    expect(getPricingFaqs(true).some((faq) => retired.test(faq.q) || retired.test(faq.a))).toBe(false);

    const offers = graph[0].offers as Array<{ name: string; price: string; description?: string }>;
    expect(offers.find((offer) => offer.name === "Free")).toMatchObject({ price: "0" });
    expect(offers.map((offer) => offer.price)).toEqual(["0", "49.90", "97.90", "197.90", "538.92", "998.58", "1899.84"]);

    const pricing = readFileSync(resolve(process.cwd(), "public/pricing.txt"), "utf8");
    expect(pricing).not.toMatch(retired);
    expect(pricing).toContain("https://orbmetrics.example/pricing");
    expect(pricing).not.toMatch(/15 dias|## Free/);
    expect(section(pricing, "## Start", "## Pro")).toMatch(/até 200 pedidos por mês/);
    expect(section(pricing, "## Pro", "## Scale")).toMatch(/até 1\.500 pedidos por mês/);
    expect(section(pricing, "## Scale", "## Informações gerais")).toMatch(/pedidos ilimitados/);
    expect(section(pricing, "## Pro", "## Scale")).toMatch(/Em breve: Gestão de estoque/);
    expect(section(pricing, "## Scale", "## Informações gerais")).toMatch(/Em breve: Agente de IA integrado/);
    expect(pricing).toContain("R$ 49,90");
    expect(pricing).toContain("R$ 97,90");
    expect(pricing).toContain("R$ 197,90");

    const llms = readFileSync(resolve(process.cwd(), "public/llms.txt"), "utf8");
    expect(llms).not.toMatch(retired);
    const planLines = llms.split("\n").filter((line) => /^- (Free|Start|Pro|Scale):/.test(line));
    expect(planLines).toHaveLength(3);
    expect(llms).not.toMatch(/15 dias|^- Free:/m);
  });
});
