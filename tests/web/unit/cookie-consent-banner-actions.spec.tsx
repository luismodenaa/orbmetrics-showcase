import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CookieConsentBanner } from "../../../apps/web/components/cookie-consent/cookie-consent-banner";

const props = {
  visible: true,
  preferencesOpen: false,
  draft: { analytics: true, marketing: true, preferences: false },
  onDraftChange: vi.fn(),
  config: null,
  saving: false,
  onAcceptAll: vi.fn(),
  onSaveCustom: vi.fn(),
  onClose: vi.fn(),
};

describe("ações do aviso de cookies", () => {
  afterEach(cleanup);

  it("exibe somente Continuar na entrada, associado à ativação completa", () => {
    render(<CookieConsentBanner {...props} />);
    expect(screen.queryByText("Desativar opcionais")).toBeNull();
    expect(screen.queryByText("Personalizar")).toBeNull();
    expect(screen.queryByText("Salvar preferências")).toBeNull();
    expect(screen.queryByLabelText("Fechar preferências de cookies")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    expect(props.onAcceptAll).toHaveBeenCalledTimes(1);
  });

  it("oferece controles de desativação ao abrir pelo rodapé", () => {
    const onDraftChange = vi.fn();
    render(<CookieConsentBanner {...props} preferencesOpen onDraftChange={onDraftChange} />);
    expect(screen.queryByRole("button", { name: "Continuar" })).toBeNull();
    fireEvent.click(screen.getByRole("switch", { name: "Analytics" }));
    expect(onDraftChange).toHaveBeenCalledWith("analytics", false);
    fireEvent.click(screen.getByRole("switch", { name: "Cookies de Marketing" }));
    expect(onDraftChange).toHaveBeenCalledWith("marketing", false);
    fireEvent.click(screen.getByRole("switch", { name: "Cookies de Preferências" }));
    expect(onDraftChange).toHaveBeenCalledWith("preferences", true);
    fireEvent.click(screen.getByRole("button", { name: "Salvar preferências" }));
    expect(props.onSaveCustom).toHaveBeenCalledTimes(1);
  });

  it("bloqueia ações enquanto salva preferências", () => {
    render(<CookieConsentBanner {...props} preferencesOpen saving />);
    expect(screen.getByRole("button", { name: "Salvando…" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("switch", { name: "Analytics" }).hasAttribute("disabled")).toBe(true);
  });
});
