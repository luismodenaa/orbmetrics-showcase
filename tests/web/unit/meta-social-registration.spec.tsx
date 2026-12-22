import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), setUser: vi.fn(), track: vi.fn() }));
const router = { push: mocks.push, replace: mocks.replace };
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/store/auth.store", () => ({ useAuthStore: (select: (state: { setUser: typeof mocks.setUser }) => unknown) => select({ setUser: mocks.setUser }) }));
vi.mock("@/components/cookie-consent/cookie-consent-context", () => ({ useCookieConsent: () => ({ marketingTrackingAllowed: true, config: { vendors: { metaPixel: { id: "pixel" } } } }) }));
vi.mock("@/lib/analytics-vendors", () => ({ trackEmailRegistrationConfirmed: mocks.track }));
vi.mock("@/components/auth/auth-showcase-panel", () => ({ AuthShowcasePanel: () => null }));
import Page from "../../../apps/web/app/(auth)/register/complete/page";
const pending = { provider: "GOOGLE", email: "test@example.com", name: "Seller Test", plan: "PRO", billingInterval: "MONTHLY", timezone: "America/Sao_Paulo" };
beforeEach(() => { vi.clearAllMocks(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
describe("cadastro social e conversões", () => {
  it("só mede cadastro após sucesso da API e aguarda antes de navegar", async () => {
    let resolve: (value: Response) => void = () => undefined;
    const success = new Promise<Response>(done => { resolve = done; });
    const fetch = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify(pending))).mockReturnValueOnce(success);
    vi.stubGlobal("fetch", fetch);
    render(<Page />);
    const button = await screen.findByRole("button", { name: "Criar conta" });
    expect(mocks.track).not.toHaveBeenCalled();
    fireEvent.click(button);
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    expect(mocks.track).not.toHaveBeenCalled();
    resolve(new Response(JSON.stringify({ user: { id: "u1" }, next: "/dashboard" })));
    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith("/dashboard"));
    expect(mocks.track).toHaveBeenCalledWith({ marketingAllowed: true, metaPixelId: "pixel", method: "social" });
    expect(mocks.track.mock.invocationCallOrder[0]).toBeLessThan(mocks.push.mock.invocationCallOrder[0]);
  });
  it("falha de cadastro não produz conversão", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response(JSON.stringify(pending))).mockResolvedValueOnce(new Response('{"message":"Falha no cadastro"}', { status: 400 })));
    render(<Page />); fireEvent.click(await screen.findByRole("button", { name: "Criar conta" }));
    await screen.findByText("Falha no cadastro"); expect(mocks.track).not.toHaveBeenCalled();
  });
});
