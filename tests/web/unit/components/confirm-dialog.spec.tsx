import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

afterEach(cleanup);

describe("ConfirmDialog", () => {
  it("expõe a decisão e encaminha a confirmação", () => {
    const onConfirm = vi.fn();

    render(
      <ConfirmDialog
        open
        title="Desconectar conta"
        description="O histórico será preservado."
        confirmLabel="Desconectar"
        variant="destructive"
        onOpenChange={vi.fn()}
        onConfirm={onConfirm}
      />,
    );

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByText("O histórico será preservado.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Desconectar" }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it("bloqueia confirmação e cancelamento durante uma operação", () => {
    render(
      <ConfirmDialog
        open
        title="Desconectar conta"
        description="Aguarde a conclusão."
        confirmLabel="Desconectar"
        busy
        onOpenChange={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );

    expect(screen.getByRole("dialog").getAttribute("aria-busy")).toBe("true");
    expect(
      (screen.getByRole("button", { name: "Cancelar" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      (
        screen.getByRole("button", {
          name: "Desconectar",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });
});
