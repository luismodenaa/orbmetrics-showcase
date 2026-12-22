import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import LandingPage from "../../../apps/web/app/page";
import { HumanSupport } from "../../../apps/web/app/(marketing)/_components/sections/human-support";
import { LandingFinalCta } from "../../../apps/web/app/(marketing)/_components/sections/landing-final-cta";
import { MobileStore } from "../../../apps/web/app/(marketing)/_components/sections/mobile-store";
import { SellerJourney } from "../../../apps/web/app/(marketing)/_components/sections/seller-journey";
import {
  PHONE_DEMO_CYCLE_MS,
  PHONE_DEMO_FIRST_AT_MS,
  PHONE_DEMO_NOTIFICATIONS,
  PHONE_DEMO_STEP_MS,
  formatDemoBrl,
  formatDemoPercent,
  phoneDemoPanel,
  phoneDemoSchedule,
} from "../../../apps/web/app/(marketing)/_lib/phone-store-demo";

const capture = vi.hoisted(() => vi.fn());

vi.mock("next/link", () => ({
  default: ({ children, onClick, ...props }: ComponentProps<"a">) => (
    <a {...props} onClick={(event) => { event.preventDefault(); onClick?.(event); }}>{children}</a>
  ),
}));
vi.mock("@/lib/analytics-vendors", () => ({ capturePosthogEvent: capture }));
vi.mock("@/components/json-ld", () => ({ JsonLd: () => null }));
vi.mock("@/lib/landing-json-ld", () => ({ landingJsonLdString: "{}" }));

// A composição da página é o que se testa: as seções existentes viram marcadores com o mesmo lugar no DOM.
const marker = vi.hoisted(() => (name: string) => () => <section><h2>{name}</h2></section>);
vi.mock("../../../apps/web/app/(marketing)/_components/landing-navbar", () => ({ LandingNavbar: () => <nav /> }));
vi.mock("../../../apps/web/app/(marketing)/_components/landing-footer", () => ({ LandingFooter: () => <footer /> }));
vi.mock("../../../apps/web/app/(marketing)/_components/landing-analytics", () => ({ LandingAnalytics: () => null }));
vi.mock("../../../apps/web/app/(marketing)/_components/sections/landing-hero", () => ({ LandingHero: marker("hero") }));
vi.mock("../../../apps/web/app/(marketing)/_components/sections/margin-story", () => ({ MarginStory: marker("margem") }));
vi.mock("../../../apps/web/app/(marketing)/_components/sections/seller-routine", () => ({ SellerRoutine: marker("rotina") }));
vi.mock("../../../apps/web/app/(marketing)/_components/sections/product-scenes", () => ({ ProductScenes: marker("Priorize os produtos que dão lucro.") }));
vi.mock("../../../apps/web/app/(marketing)/_components/sections/pricing-cards", () => ({ PricingCards: marker("planos") }));
vi.mock("../../../apps/web/app/(marketing)/_components/sections/faq-accordion", () => ({ FaqAccordion: marker("faq") }));

type ObserverCallback = (entries: Array<{ isIntersecting: boolean }>) => void;
let observers: Array<{ callback: ObserverCallback; disconnect: ReturnType<typeof vi.fn> }> = [];
let reducedMotion = false;
let motionListeners: Array<() => void> = [];

function setVisible(isIntersecting: boolean) {
  act(() => observers.forEach((observer) => observer.callback([{ isIntersecting }])));
}

function setDocumentVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, "visibilityState", { configurable: true, value: state });
  act(() => document.dispatchEvent(new Event("visibilitychange")));
}

beforeEach(() => {
  vi.useFakeTimers();
  observers = [];
  motionListeners = [];
  reducedMotion = false;
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      disconnect = vi.fn();
      constructor(callback: ObserverCallback) {
        observers.push({ callback, disconnect: this.disconnect });
      }
      observe() {}
    },
  );
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() { return query.includes("reduce") && reducedMotion; },
    addEventListener: (_: string, listener: () => void) => motionListeners.push(listener),
    removeEventListener: (_: string, listener: () => void) => { motionListeners = motionListeners.filter((item) => item !== listener); },
  }));
});

afterEach(() => {
  cleanup();
  capture.mockClear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const notifications = () => screen.queryAllByTestId("phone-demo-notification").map((node) => node.textContent ?? "");
const revenue = () => screen.getByTestId("phone-demo-revenue").textContent;
const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

describe("ordem das dobras e headline final", () => {
  it("coloca suporte, fases e loja no bolso entre as cenas de produto e os planos", async () => {
    render(await LandingPage());
    const headings = screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent);
    expect(headings).toEqual([
      "hero",
      "margem",
      "rotina",
      "Priorize os produtos que dão lucro.",
      "Do número à decisão, com a gente do lado.",
      "Em qualquer fase, a OrbMetrics vai junto.",
      "Sua loja no bolso, em tempo real.",
      "planos",
      "faq",
      "O marketplace te deu escala. A gestão começa aqui.",
    ]);
  });

  it("troca só a headline final e mantém o parágrafo, os botões e o tracking", () => {
    render(<LandingFinalCta />);
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("O marketplace te deu escala. A gestão começa aqui.");
    expect(screen.queryByText(/Sua margem já está nos dados/)).toBeNull();
    expect(screen.getByText("Conecte sua operação e acompanhe vendas, custos, produtos e Ads em uma leitura preparada para decisão.")).toBeTruthy();
    const trial = screen.getByRole("link", { name: /Criar conta/ });
    expect(trial.getAttribute("href")).toBe("/register");
    fireEvent.click(trial);
    expect(capture).toHaveBeenCalledWith(expect.any(String), { cta: "free_trial", location: "final_cta" });
    expect(screen.getByRole("link", { name: "Ver planos" }).getAttribute("href")).toBe("/pricing");
  });
});

describe("dobra 04, suporte humano", () => {
  it("compara as cinco linhas do mercado com a OrbMetrics usando o texto da issue", () => {
    render(<HumanSupport />);
    const table = screen.getByRole("table", { name: /padrão do mercado comparado ao da OrbMetrics/ });
    expect(within(table).getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual(["No padrão do mercado", "Na OrbMetrics"]);
    const rows = within(table).getAllByRole("row").slice(1).map((row) => within(row).getAllByRole("cell").map((cell) => cell.textContent));
    expect(rows).toEqual([
      ["Dúvida? Abre um ticket.", "Reunião ao vivo, com a explicação na sua tela."],
      ["Quem responde é um robô.", "Quem responde é uma pessoa."],
      ["“Aguarde 48 horas.”", "Resposta na hora, em horário comercial."],
      ["Você aprende sozinho.", "Todo mês, um webinar com as atualizações do mercado de e-commerce."],
      ["Você é mais um.", "No plano Scale, um gerente de contas que conhece a sua operação."],
    ]);
    expect(screen.getByText("Você conhece o padrão: assina a ferramenta e vira um número de cadastro.")).toBeTruthy();
  });
});

describe("dobra 06, fases do vendedor", () => {
  it("apresenta as três fases na ordem com títulos e descrições da issue", () => {
    render(<SellerJourney />);
    const items = screen.getAllByRole("listitem").map((item) => item.textContent);
    expect(items).toEqual([
      "InicianteComece pelos números.Quem entende os números desde o início cresce de forma saudável e sustentável.",
      "IntermediárioO negócio cresceu. A gestão tem que crescer junto.Mais pedidos, mais anúncios e mais campanhas pedem mais controle.",
      "AvançadoNesse tamanho, errar custa caro.Uma promoção mal calculada ou uma campanha fora da linha vira prejuízo em escala.",
    ]);
  });

  it("não usa travessão nas dobras novas", () => {
    const { container } = render(<><HumanSupport /><SellerJourney /><MobileStore /></>);
    expect(container.textContent).not.toContain("—");
    expect(container.textContent).not.toMatch(/\bleverage|seamless|unlock\b/i);
  });
});

describe("dados da demonstração", () => {
  it("segue o ritmo pedido e tem exatamente as três notificações da issue", () => {
    expect(PHONE_DEMO_NOTIFICATIONS.map((item) => item.title)).toEqual(["Nova venda", "Frete alterado", "Campanha fora da meta"]);
    expect(phoneDemoSchedule()).toEqual([PHONE_DEMO_FIRST_AT_MS, PHONE_DEMO_FIRST_AT_MS + PHONE_DEMO_STEP_MS, PHONE_DEMO_FIRST_AT_MS + 2 * PHONE_DEMO_STEP_MS]);
    expect(PHONE_DEMO_STEP_MS).toBe(1500);
    expect(PHONE_DEMO_CYCLE_MS).toBeGreaterThanOrEqual(8000);
    expect(PHONE_DEMO_CYCLE_MS).toBeLessThanOrEqual(10000);
    expect(PHONE_DEMO_NOTIFICATIONS[0].detail).toBe("Kit de potes · R$ 189,90 · margem R$ 46,50 (24,5%)");
  });

  it("soma a venda ao painel uma única vez e mantém os valores em BRL", () => {
    const before = phoneDemoPanel(0);
    const after = phoneDemoPanel(1);
    expect(formatDemoBrl(before.revenueCents)).toBe("R$ 4.280,00");
    expect(formatDemoBrl(after.revenueCents)).toBe("R$ 4.469,90");
    expect(after.orders).toBe(before.orders + 1);
    expect(after.recentOrders[0]).toEqual({ product: "Kit de potes", revenueCents: 18990 });
    expect(after.recentOrders).toHaveLength(2);
    expect(phoneDemoPanel(2)).toEqual(after);
    expect(phoneDemoPanel(3)).toEqual(after);
    expect(formatDemoPercent(before.marginCents, before.revenueCents)).toBe("24,0%");
  });
});

describe("iPhone com notificações simuladas", () => {
  it("sem animação ainda mostra o iPhone parado com as três notificações e o painel final, identificado como simulação", () => {
    render(<MobileStore />);
    expect(screen.getByRole("heading", { level: 2, name: "Sua loja no bolso, em tempo real." })).toBeTruthy();
    expect(screen.getByText(/o painel de vendas atualiza em tempo real: faturamento do dia, pedidos e margem, de onde você estiver\./)).toBeTruthy();
    expect(notifications()).toHaveLength(3);
    expect(revenue()).toBe("R$ 4.469,90");
    expect(screen.queryByText(/A demonstração usa dados simulados\./)).toBeNull();
    expect(screen.getByTestId("phone-demo-screen").className).not.toContain("animate-in");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("só anima quando a seção aparece: notificações descem uma a uma e a venda faz o faturamento subir", () => {
    render(<MobileStore />);
    expect(vi.getTimerCount()).toBe(0);
    setVisible(true);

    expect(notifications()).toEqual([]);
    expect(revenue()).toBe("R$ 4.280,00");
    expect(screen.getByTestId("phone-demo-screen").className).toContain("animate-in");

    advance(PHONE_DEMO_FIRST_AT_MS);
    expect(notifications()).toHaveLength(1);
    expect(notifications()[0]).toContain("Nova venda");
    expect(notifications()[0]).toContain("margem R$ 46,50 (24,5%)");
    expect(revenue()).toBe("R$ 4.469,90");
    expect(screen.getByTestId("phone-demo-orders").textContent).toBe("32");

    advance(PHONE_DEMO_STEP_MS);
    expect(notifications().map((text) => text.includes("Frete alterado"))).toEqual([false, true]);
    advance(PHONE_DEMO_STEP_MS);
    expect(notifications()).toHaveLength(3);
    expect(notifications()[2]).toContain("Campanha fora da meta");
    expect(revenue()).toBe("R$ 4.469,90");
  });

  it("recomeça em loop no fim do ciclo e volta ao painel inicial", () => {
    render(<MobileStore />);
    setVisible(true);
    advance(PHONE_DEMO_CYCLE_MS - 1);
    expect(notifications()).toHaveLength(3);
    advance(1);
    expect(notifications()).toEqual([]);
    expect(revenue()).toBe("R$ 4.280,00");
    advance(PHONE_DEMO_FIRST_AT_MS);
    expect(notifications()).toHaveLength(1);
    advance(PHONE_DEMO_CYCLE_MS - PHONE_DEMO_FIRST_AT_MS);
    expect(notifications()).toEqual([]);
  });

  it("para e volta ao estado parado quando sai da tela ou a aba fica oculta, sem timers pendentes", () => {
    render(<MobileStore />);
    setVisible(true);
    advance(PHONE_DEMO_FIRST_AT_MS);
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    setVisible(false);
    expect(vi.getTimerCount()).toBe(0);
    expect(notifications()).toHaveLength(3);
    expect(screen.getByTestId("phone-demo-screen").className).not.toContain("animate-in");

    setVisible(true);
    expect(notifications()).toEqual([]);
    setDocumentVisibility("hidden");
    expect(vi.getTimerCount()).toBe(0);
    expect(notifications()).toHaveLength(3);
    setDocumentVisibility("visible");
    expect(vi.getTimerCount()).toBeGreaterThan(0);
  });

  it("com reduzir movimento fica parado com as notificações visíveis, mesmo na tela, e reage à mudança da preferência", () => {
    reducedMotion = true;
    render(<MobileStore />);
    setVisible(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(notifications()).toHaveLength(3);
    expect(screen.getByTestId("phone-demo-screen").className).not.toContain("animate-in");

    reducedMotion = false;
    act(() => motionListeners.forEach((listener) => listener()));
    expect(notifications()).toEqual([]);
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    reducedMotion = true;
    act(() => motionListeners.forEach((listener) => listener()));
    expect(vi.getTimerCount()).toBe(0);
    expect(notifications()).toHaveLength(3);
  });

  it("limpa timers, observer e listeners ao desmontar", () => {
    const { unmount } = render(<MobileStore />);
    setVisible(true);
    advance(PHONE_DEMO_FIRST_AT_MS);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    expect(observers[0].disconnect).toHaveBeenCalled();
    expect(motionListeners).toHaveLength(0);
  });

  it("permanece estático quando o navegador não oferece IntersectionObserver", () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    render(<MobileStore />);
    expect(vi.getTimerCount()).toBe(0);
    expect(notifications()).toHaveLength(3);
  });

  it("descreve o painel para leitores de tela sem anunciar os números que mudam", () => {
    render(<MobileStore />);
    expect(screen.getByTestId("phone-demo-screen").getAttribute("aria-hidden")).toBe("true");
    const caption = screen.getByText(/Painel com faturamento do dia, pedidos e margem\. Notificações: nova venda com a margem da venda, frete alterado e campanha fora da meta\./);
    expect(caption).toBe(screen.getByRole("figure").querySelector("figcaption"));
    expect(caption.classList.contains("sr-only")).toBe(true);
  });
});

describe("pausar e retomar a demonstração (WCAG 2.2.2)", () => {
  const control = () => screen.getByRole("button", { name: /animação$/ });
  const toggle = () => act(() => { fireEvent.click(control()); });

  it("oferece um botão nativo rotulado enquanto a demonstração pode animar e some quando não há movimento", () => {
    render(<MobileStore />);
    expect(screen.queryByRole("button")).toBeNull();
    setVisible(true);
    const button = control();
    expect(button.tagName).toBe("BUTTON");
    expect(button.getAttribute("type")).toBe("button");
    expect(button.textContent).toBe("Pausar animação");
    expect(button.className).toContain("h-11");
    button.focus();
    expect(document.activeElement).toBe(button);

    reducedMotion = true;
    act(() => motionListeners.forEach((listener) => listener()));
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("pausa no meio da sequência: congela notificações e números e para os timers", () => {
    render(<MobileStore />);
    setVisible(true);
    advance(PHONE_DEMO_FIRST_AT_MS + PHONE_DEMO_STEP_MS);
    expect(notifications()).toHaveLength(2);
    toggle();

    expect(control().textContent).toBe("Retomar animação");
    expect(vi.getTimerCount()).toBe(0);
    expect(screen.getByTestId("phone-demo-screen").className).not.toContain("animate-in");
    advance(PHONE_DEMO_CYCLE_MS * 3);
    expect(notifications()).toHaveLength(2);
    expect(revenue()).toBe("R$ 4.469,90");
    expect(screen.getByTestId("phone-demo-orders").textContent).toBe("32");
  });

  it("retoma de onde parou, sem repetir a venda, e respeita o tempo que faltava para a próxima notificação", () => {
    render(<MobileStore />);
    setVisible(true);
    advance(PHONE_DEMO_FIRST_AT_MS + PHONE_DEMO_STEP_MS + 1000);
    toggle();
    advance(60_000);
    toggle();

    expect(control().textContent).toBe("Pausar animação");
    expect(notifications()).toHaveLength(2);
    // Só falta a terceira notificação e o fim do ciclo: nada das já exibidas é reagendado.
    expect(vi.getTimerCount()).toBe(2);
    advance(PHONE_DEMO_STEP_MS - 1000 - 1);
    expect(notifications()).toHaveLength(2);
    advance(1);
    expect(notifications()).toHaveLength(3);
    expect(revenue()).toBe("R$ 4.469,90");
    expect(screen.getByTestId("phone-demo-orders").textContent).toBe("32");
  });

  it("depois de retomar ainda fecha o ciclo no tempo certo e recomeça o loop", () => {
    render(<MobileStore />);
    setVisible(true);
    const pausedAt = PHONE_DEMO_FIRST_AT_MS + PHONE_DEMO_STEP_MS;
    advance(pausedAt);
    toggle();
    advance(10_000);
    toggle();
    advance(PHONE_DEMO_CYCLE_MS - pausedAt - 1);
    expect(notifications()).toHaveLength(3);
    advance(1);
    expect(notifications()).toEqual([]);
    expect(revenue()).toBe("R$ 4.280,00");
    advance(PHONE_DEMO_FIRST_AT_MS);
    expect(notifications()).toHaveLength(1);
  });

  it("pausado não recomeça sozinho ao sair da tela, ocultar a aba ou mudar a preferência de movimento", () => {
    render(<MobileStore />);
    setVisible(true);
    advance(PHONE_DEMO_FIRST_AT_MS + PHONE_DEMO_STEP_MS);
    toggle();

    setVisible(false);
    expect(notifications()).toHaveLength(2);
    setVisible(true);
    expect(notifications()).toHaveLength(2);
    setDocumentVisibility("hidden");
    setDocumentVisibility("visible");
    expect(notifications()).toHaveLength(2);
    expect(vi.getTimerCount()).toBe(0);

    reducedMotion = true;
    act(() => motionListeners.forEach((listener) => listener()));
    expect(notifications()).toHaveLength(3);
    expect(screen.queryByRole("button")).toBeNull();
    reducedMotion = false;
    act(() => motionListeners.forEach((listener) => listener()));
    expect(notifications()).toHaveLength(2);
    expect(control().textContent).toBe("Retomar animação");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("retomar fora da tela não anima; ao voltar para a tela o ciclo começa do início", () => {
    render(<MobileStore />);
    setVisible(true);
    advance(PHONE_DEMO_FIRST_AT_MS);
    toggle();
    setVisible(false);
    toggle();
    expect(vi.getTimerCount()).toBe(0);
    expect(notifications()).toHaveLength(3);
    setVisible(true);
    expect(notifications()).toEqual([]);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
  });

  it("desmontar pausado não deixa timers nem listeners", () => {
    const { unmount } = render(<MobileStore />);
    setVisible(true);
    advance(PHONE_DEMO_FIRST_AT_MS);
    toggle();
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    expect(motionListeners).toHaveLength(0);
  });
});
