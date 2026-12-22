import { render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PwaPushBootstrap } from "@/app/dashboard/_components/pwa-push-bootstrap";
import { registerPushServiceWorker } from "@/lib/web-push-client";
import { useAuthStore } from "@/store/auth.store";

vi.mock("@/app/dashboard/_components/pwa-push-onboarding-dialog", () => ({
  PwaPushOnboardingDialog: ({ open }: { open: boolean }) => (
    <div data-testid="onboarding" data-open={String(open)} />
  ),
}));

const serviceWorkerDescriptor = Object.getOwnPropertyDescriptor(
  Navigator.prototype,
  "serviceWorker",
);

function setServiceWorker(value: unknown) {
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value,
  });
}

describe("Web Push sem Service Worker disponível (Safari iOS)", () => {
  beforeEach(() => {
    localStorage.clear();
    setServiceWorker(undefined);
  });

  afterEach(() => {
    delete (navigator as { serviceWorker?: unknown }).serviceWorker;
    if (serviceWorkerDescriptor) {
      Object.defineProperty(Navigator.prototype, "serviceWorker", serviceWorkerDescriptor);
    }
    useAuthStore.setState({ user: null });
    vi.restoreAllMocks();
  });

  it("registerPushServiceWorker rejeita em vez de lançar de forma síncrona", async () => {
    let returned: Promise<unknown> | undefined;
    expect(() => {
      returned = registerPushServiceWorker();
    }).not.toThrow();
    await expect(returned).rejects.toThrow(/Service Worker/);
  });

  it("registerPushServiceWorker mantém o registro em navegadores com suporte", async () => {
    const registration = { scope: "/" };
    const register = vi.fn().mockResolvedValue(registration);
    setServiceWorker({ register });

    await expect(registerPushServiceWorker()).resolves.toBe(registration);
    expect(register).toHaveBeenCalledWith("/push-service-worker.js", {
      scope: "/",
      updateViaCache: "none",
    });
  });

  it("o dashboard monta sem erro não tratado quando navigator.serviceWorker não existe", async () => {
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    useAuthStore.setState({
      user: { id: "user-1", isMember: false } as never,
    });

    const { getByTestId } = render(<PwaPushBootstrap />);

    await waitFor(() => expect(getByTestId("onboarding").dataset.open).toBe("false"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    process.off("unhandledRejection", unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });
});
