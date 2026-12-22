import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LandingHero } from "../../../apps/web/app/(marketing)/_components/sections/landing-hero";
import { MarginStory } from "../../../apps/web/app/(marketing)/_components/sections/margin-story";
import { ProductScenes } from "../../../apps/web/app/(marketing)/_components/sections/product-scenes";
import { SellerRoutine } from "../../../apps/web/app/(marketing)/_components/sections/seller-routine";

const capture = vi.hoisted(() => vi.fn());

vi.mock("next/link", () => ({
  default: ({ children, onClick, ...props }: ComponentProps<"a">) => (
    <a {...props} onClick={(event) => { event.preventDefault(); onClick?.(event); }}>{children}</a>
  ),
}));
vi.mock("next/image", () => ({
  default: ({ alt, ...props }: ComponentProps<"img">) => <img alt={alt} {...props} />,
}));
vi.mock("@/lib/analytics-vendors", () => ({ capturePosthogEvent: capture }));
vi.mock("../../../apps/web/app/(marketing)/_components/ui/dashboard-spotlight", () => ({
  DashboardSpotlight: () => <div>Prévia da dashboard</div>,
}));

afterEach(() => {
  cleanup();
  capture.mockClear();
});

describe("caminho de cadastro na landing", () => {
  it.each([false, true])("explica a autorização oficial no hero com oferta Free ativa=%s", (plansV2Available) => {
    render(<LandingHero plansV2Available={plansV2Available} />);
    expect(screen.getByText("Conexões oficiais com Mercado Livre e Shopee.")).toBeTruthy();
    expect(screen.getByText(/Você autoriza o acesso no próprio marketplace, sem compartilhar sua senha com a OrbMetrics/)).toBeTruthy();
  });

  it("usa um CTA neutro antes da ativação persistida", () => {
    render(<LandingHero plansV2Available={false} />);
    expect(screen.getByRole("link", { name: "Criar conta" }).getAttribute("href")).toBe("/register");
    expect(screen.queryByText(/15 dias|Começar no Free/i)).toBeNull();
  });
  it("oferece cadastro no Free junto da prévia e informa o limite mensal", () => {
    render(<LandingHero plansV2Available />);

    expect(screen.getByRole("link", { name: "Começar no Free" })).toBeTruthy();
    expect(screen.getByText(/Até 50 pedidos por mês/)).toBeTruthy();
    expect(screen.queryByText(/15 dias/i)).toBeNull();
    expect(screen.getByText(/sem cartão ou cobrança automática/)).toBeTruthy();
    expect(screen.getByText(/Prévia ilustrativa/)).toBeTruthy();
    const preview = document.getElementById("produto");
    expect(preview).not.toBeNull();
    const cta = within(preview!).getByRole("link", { name: /Acompanhar meus dados/ });
    expect(cta.getAttribute("href")).toBe("/register");
    fireEvent.click(cta);
    expect(capture).toHaveBeenCalledWith(expect.any(String), {
      cta: "free_trial",
      location: "product_preview",
    });
  });

  it("explica a entrada antes das áreas de produto", () => {
    const { container } = render(<SellerRoutine />);

    expect(screen.getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getByText(/informe os custos dos produtos/)).toBeTruthy();
    expect(container.querySelector("video")).toBeNull();
  });

  it("identifica a decomposição da margem como demonstração", () => {
    render(<MarginStory />);
    expect(screen.getByText(/Exemplo ilustrativo que considera taxas/)).toBeTruthy();
  });

  it("mostra frete, Ads e promoções com CTA de cadastro", () => {
    render(<ProductScenes />);

    expect(screen.queryByText(/Exemplos ilustrativos das telas da OrbMetrics\./)).toBeNull();
    expect(screen.getByText("Impacto mensal estimado")).toBeTruthy();
    expect(screen.getByText("Dados consolidados até ontem")).toBeTruthy();
    expect(screen.getByText("ROAS")).toBeTruthy();
    expect(screen.getByText("ACOS")).toBeTruthy();
    expect(screen.getByText("TACOS")).toBeTruthy();
    expect(screen.getByText("Meta ≤25%")).toBeTruthy();
    expect(screen.getByText("Meta ≤10%")).toBeTruthy();
    expect(screen.getByText(/metas de ACOS por campanha e TACOS por conta/)).toBeTruthy();
    expect(screen.getByText(/Campanha Acessórios · margem após Ads/)).toBeTruthy();
    expect(screen.getByText("Mínima definida: 18%")).toBeTruthy();
    expect(screen.getByText(/duplique uma campanha anterior ou monte uma nova com seleção em lote/)).toBeTruthy();
    expect(screen.getByText(/produto mais vendido na promoção/)).toBeTruthy();
    expect(screen.getAllByText(/No Mercado Livre/)).toHaveLength(2);
  });

  it("mantém os blocos rejeitados ausentes e preserva os CTAs com tracking", () => {
    render(<ProductScenes />);
    expect(screen.queryByRole("heading", { name: "Seu campeão de vendas também dá lucro?" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Quais anúncios merecem atenção?" })).toBeNull();
    expect(screen.queryByRole("figure", { name: "Exemplo de análise de vendas e Curva ABC" })).toBeNull();
    expect(screen.queryByText(/diagnóstico aponta anúncios com visitas sem vendas/)).toBeNull();
    expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(4);

    const ctas = screen.getAllByRole("link", { name: /Acompanhar meus dados/ });
    expect(ctas).toHaveLength(4);
    for (const [index, location] of ["shipping_scene", "ads_scene", "promotions_scene", "sales_analysis_scene"].entries()) {
      expect(ctas[index].getAttribute("href")).toBe("/register");
      fireEvent.click(ctas[index]);
      expect(capture).toHaveBeenNthCalledWith(index + 1, expect.any(String), {
        cta: "free_trial",
        location,
      });
    }
    expect(screen.queryByRole("link", { name: /Ver planos/ })).toBeNull();
  });

  it("demonstra lucro e margem sem exigir interação na prévia", () => {
    render(<ProductScenes />);
    const preview = within(screen.getByRole("figure", { name: "Demonstração de Análise de Vendas" }));
    expect(screen.getByRole("heading", { name: "Priorize os produtos que dão lucro." })).toBeTruthy();
    expect(preview.getByText(/Exemplo ilustrativo · todos os custos incluídos/)).toBeTruthy();
    const products = preview.getAllByRole("listitem");
    expect(products).toHaveLength(2);
    for (const [index, name, classification, revenue, result, volume, margin] of [
      [0, "Kit de potes", "Campeão de Vendas", "R$ 6.000,00", "R$ 1.200,00", "40 pedidos · 50 unidades", "20% de margem"],
      [1, "Caixa organizadora", "Vendendo com Prejuízo", "R$ 7.500,00", "-R$ 300,00", "50 pedidos · 60 unidades", "-4% de margem"],
    ] as const) {
      const product = within(products[index]);
      expect(product.getByText(name)).toBeTruthy();
      expect(product.getByText(classification)).toBeTruthy();
      expect(product.getByText(volume)).toBeTruthy();
      expect(product.getByText(margin)).toBeTruthy();
      const text = products[index].textContent?.replace(/\s/g, " ");
      expect(text).toContain(`Faturamento do produto: ${revenue}`);
      expect(text).toContain(`${result} de resultado após custos`);
    }
    expect(preview.getByText(/Na caixa organizadora, Ads consumiu/)).toBeTruthy();
    expect(preview.getByText("27% do faturamento.")).toBeTruthy();
    expect(preview.queryByRole("button")).toBeNull();
    expect(screen.getByText(/depois de taxas, imposto, frete, CMV e Ads/)).toBeTruthy();
  });
});
