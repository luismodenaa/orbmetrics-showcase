import { beforeEach, describe, expect, it, vi } from "vitest";

const posthog = vi.hoisted(() => ({
  init: vi.fn(),
  opt_in_capturing: vi.fn(),
  opt_out_capturing: vi.fn(),
  reset: vi.fn(),
  register: vi.fn(),
  capture: vi.fn(),
  identify: vi.fn(),
  group: vi.fn(),
  startSessionRecording: vi.fn(),
  stopSessionRecording: vi.fn(),
}));

vi.mock("posthog-js", () => ({ default: posthog }));

const vendor = {
  key: "posthog",
  label: "PostHog",
  category: "analytics" as const,
  enabled: true,
  id: "ph-project",
};

const user = {
  id: "user-1",
  name: "Usuário teste",
  email: "user@example.test",
  authPurpose: "user_access" as const,
};

describe("replay das páginas públicas e do dashboard", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    window.history.replaceState({}, "", "/");
  });

  it("mantém o replay da landing no dashboard autenticado e para fora do escopo", async () => {
    const client = await import("../../../apps/web/lib/posthog-client");
    await client.bootstrapPosthogClient(vendor);
    expect(posthog.init).toHaveBeenCalledWith(
      "ph-project",
      expect.objectContaining({
        disable_session_recording: true,
        session_recording: expect.objectContaining({ maskAllInputs: true }),
      }),
    );
    expect(posthog.startSessionRecording).toHaveBeenCalledTimes(1);
    await client.syncPosthogSessionRecording("/dashboard/vendas", true);
    await client.syncPosthogSessionRecording("/dashboard/financeiro", true);
    expect(posthog.startSessionRecording).toHaveBeenCalledTimes(1);
    expect(posthog.stopSessionRecording).not.toHaveBeenCalled();
    await client.syncPosthogSessionRecording("/admin/login", true);
    expect(posthog.stopSessionRecording).toHaveBeenCalledTimes(1);
    await client.syncPosthogSessionRecording("/register");
    expect(posthog.startSessionRecording).toHaveBeenCalledTimes(2);
    await client.shutdownPosthogClient();
    expect(posthog.opt_out_capturing).toHaveBeenCalledTimes(1);
  });

  it.each(["/dashboard", "/dashboard/vendas"])("inicia replay ao acessar %s diretamente com sessão de usuário", async (path) => {
    const client = await import("../../../apps/web/lib/posthog-client");
    window.history.replaceState({}, "", path);
    await client.bootstrapPosthogClient(vendor, user);
    expect(posthog.startSessionRecording).toHaveBeenCalledTimes(1);
    expect(posthog.init).toHaveBeenCalledWith(vendor.id, expect.objectContaining({
      session_recording: {
        maskAllInputs: true,
        maskTextSelector: "[data-ph-mask], [data-sensitive]",
        blockSelector: "[data-ph-block]",
      },
    }));
  });

  it.each([null, { ...user, authPurpose: "support_access" as const }])("exclui o dashboard sem sessão de usuário (%j)", async (visitor) => {
    const client = await import("../../../apps/web/lib/posthog-client");
    window.history.replaceState({}, "", "/dashboard/vendas");
    await client.bootstrapPosthogClient(vendor, visitor);
    expect(posthog.startSessionRecording).not.toHaveBeenCalled();
  });

  it("cancela inicialização pendente quando a preferência é revogada", async () => {
    const client = await import("../../../apps/web/lib/posthog-client");
    const pending = client.bootstrapPosthogClient(vendor);
    await client.shutdownPosthogClient();
    await pending;
    expect(posthog.init).not.toHaveBeenCalled();
  });

  it("interrompe o replay do dashboard ao revogar Analytics e retoma após reativação", async () => {
    const client = await import("../../../apps/web/lib/posthog-client");
    window.history.replaceState({}, "", "/dashboard");
    await client.bootstrapPosthogClient(vendor, user);
    expect(posthog.startSessionRecording).toHaveBeenCalledTimes(1);
    await client.shutdownPosthogClient();
    expect(posthog.stopSessionRecording).toHaveBeenCalledTimes(1);
    await client.syncPosthogSessionRecording("/dashboard/vendas", true);
    expect(posthog.startSessionRecording).toHaveBeenCalledTimes(1);
    await client.bootstrapPosthogClient(vendor, user);
    expect(posthog.opt_in_capturing).toHaveBeenCalledTimes(1);
    expect(posthog.startSessionRecording).toHaveBeenCalledTimes(2);
    await client.syncPosthogSessionRecording("/dashboard", false);
    expect(posthog.stopSessionRecording).toHaveBeenCalledTimes(2);
  });

  it.each(["/pricing", "/por-que-usar", "/guias/vendas", "/login", "/register"])("preserva replay público em %s", async (path) => {
    const client = await import("../../../apps/web/lib/posthog-client");
    window.history.replaceState({}, "", path);
    await client.bootstrapPosthogClient(vendor);
    expect(posthog.startSessionRecording).toHaveBeenCalledTimes(1);
  });
});
