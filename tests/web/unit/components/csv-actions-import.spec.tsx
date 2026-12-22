import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";

import { CsvActions } from "@/app/dashboard/products/_components/csv-actions";

vi.mock("xlsx", () => ({
  read: vi.fn(() => ({ SheetNames: ["Produtos"], Sheets: { Produtos: {} } })),
  utils: { sheet_to_json: vi.fn() },
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function uploadRows(count: number) {
  vi.mocked(XLSX.utils.sheet_to_json).mockReturnValue(
    Array.from({ length: count }, (_, index) => ({
      externalId: `MLB${index}`,
      marketplace: "MERCADO_LIVRE",
      marketplaceAccountId: "account-1",
      custo: "12,50",
    })),
  );
  const file = new File(["xlsx"], "custos.xlsx");
  Object.defineProperty(file, "arrayBuffer", {
    value: async () => new ArrayBuffer(1),
  });
  fireEvent.change(document.querySelector('input[type="file"]')!, {
    target: { files: [file] },
  });
}

describe("feedback da importação de custos", () => {
  it("mostra falha parcial e atualiza os custos já processados", async () => {
    const onImportDone = vi.fn();
    vi.stubGlobal(
      "fetch",
      vi.fn()
        .mockResolvedValueOnce({ ok: true })
        .mockResolvedValueOnce({
          ok: false,
          json: async () => ({ message: "Serviço indisponível" }),
        }),
    );
    render(<CsvActions filters={{}} onImportDone={onImportDone} canImport />);

    uploadRows(55);

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Pelo menos 50 de 55 linhas foram confirmadas. Serviço indisponível",
    );
    expect(onImportDone).toHaveBeenCalledOnce();
    expect(screen.queryByText("Planilha importada com sucesso!")).toBeNull();
  });

  it("confirma somente após processar todos os lotes", async () => {
    const onImportDone = vi.fn();
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);
    render(<CsvActions filters={{}} onImportDone={onImportDone} canImport />);

    uploadRows(55);

    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toContain(
        "Planilha importada com sucesso!",
      );
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(onImportDone).toHaveBeenCalledOnce();
  });

  it("atualiza a lista quando o primeiro lote falha, pois pode ter gravado parcialmente", async () => {
    const onImportDone = vi.fn();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        json: async () => ({ message: "Acesso negado" }),
      }),
    );
    render(<CsvActions filters={{}} onImportDone={onImportDone} canImport />);

    uploadRows(1);

    expect((await screen.findByRole("alert")).textContent).toBe("Acesso negado");
    expect(onImportDone).toHaveBeenCalledOnce();
  });

  it("anuncia o progresso enquanto o lote está em andamento", async () => {
    let completeRequest: ((value: { ok: boolean }) => void) | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(
        () => new Promise((resolve) => { completeRequest = resolve; }),
      ),
    );
    render(<CsvActions filters={{}} onImportDone={vi.fn()} canImport />);

    uploadRows(1);

    expect((await screen.findByRole("status")).textContent).toContain(
      "Importando 0 de 1 linhas",
    );
    completeRequest?.({ ok: true });
    await screen.findByText("Planilha importada com sucesso!");
  });
});
