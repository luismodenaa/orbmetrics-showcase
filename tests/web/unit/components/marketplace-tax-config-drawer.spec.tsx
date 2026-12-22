import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  TaxConfigDrawer,
  type TaxConfigForm,
} from "@/app/dashboard/marketplaces/_components/tax-config-drawer";

afterEach(cleanup);

const FORM: TaxConfigForm = {
  taxRegime: "SIMPLES_NACIONAL",
  taxRatePercent: "4,00",
  taxConfigNotes: "",
  taxIrpjPercent: "",
  taxCsllPercent: "",
  taxPisPercent: "",
  taxCofinsPercent: "",
  taxIcmsPercent: "",
  taxIssPercent: "",
};

describe("TaxConfigDrawer", () => {
  it("usa o drawer compartilhado e mantém o erro no contexto do formulário", () => {
    const onChange = vi.fn();
    const onSave = vi.fn();

    render(
      <TaxConfigDrawer
        open
        accountName="Loja Principal"
        marketplaceName="Shopee"
        form={FORM}
        pendingTaxSetup={false}
        taxConfiguredAt="2026-08-20T12:00:00.000Z"
        saving={false}
        error="Não foi possível salvar a configuração fiscal."
        onChange={onChange}
        onSave={onSave}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain(
      "Não foi possível salvar",
    );
    fireEvent.change(screen.getByLabelText("Alíquota efetiva (%)"), {
      target: { value: "5,00" },
    });
    expect(onChange).toHaveBeenCalledWith({ taxRatePercent: "5,00" });
    fireEvent.click(screen.getByRole("button", { name: "Salvar impostos" }));
    expect(onSave).toHaveBeenCalledOnce();
  });

  it("fecha com Escape pelo contrato acessível do drawer", () => {
    const onClose = vi.fn();
    render(
      <TaxConfigDrawer
        open
        accountName="Loja Principal"
        marketplaceName="Shopee"
        form={FORM}
        pendingTaxSetup
        taxConfiguredAt={null}
        saving={false}
        onChange={vi.fn()}
        onSave={vi.fn()}
        onClose={onClose}
      />,
    );

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });
});
