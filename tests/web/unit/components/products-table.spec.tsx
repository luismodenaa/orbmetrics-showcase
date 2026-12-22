import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ProductsTable } from "@/app/dashboard/products/_components/products-table";
import type { ProductItem } from "@/lib/types/products";

vi.mock("@/app/dashboard/_components/product-thumbnail", () => ({
  ProductThumbnail: ({ alt }: { alt: string }) => <span>{alt}</span>,
}));

vi.mock("@/app/dashboard/products/_components/variation-cost-drawer", () => ({
  VariationCostDrawer: () => null,
}));

const ITEM: ProductItem = {
  id: "item-1",
  externalId: "MLB123",
  marketplace: "MERCADO_LIVRE",
  title: "Produto com um título muito longo para validar a coluna flexível",
  thumbnail: null,
  price: 40,
  currencyId: "BRL",
  status: "active",
  soldQty: 12,
  availableQty: 5,
  permalink: null,
  sku: "SKU-123",
  cost: 2.64,
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("tabela do catálogo de produtos", () => {
  it("mantém a coluna de custo dentro da tabela fixa e remove a coluna de status", () => {
    const { container } = render(
      <ProductsTable items={[ITEM]} onItemUpdated={vi.fn()} canWrite />,
    );

    const table = container.querySelector("table");
    expect(table).not.toBeNull();
    expect(table?.className).toContain("table-fixed");
    expect(
      within(table as HTMLTableElement).getByRole("columnheader", {
        name: "Custo",
      }),
    ).toBeTruthy();
    expect(
      within(table as HTMLTableElement).queryByRole("columnheader", {
        name: "Status",
      }),
    ).toBeNull();
    expect(table?.querySelectorAll("col")).toHaveLength(5);
  });

  it("exibe o feedback de salvamento junto ao custo atualizado", async () => {
    const updated = { ...ITEM, cost: 3.5 };
    const onItemUpdated = vi.fn();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => updated,
      }),
    );

    const { container } = render(
      <ProductsTable items={[ITEM]} onItemUpdated={onItemUpdated} canWrite />,
    );
    const table = container.querySelector("table") as HTMLTableElement;
    const costCell = within(table).getByRole("columnheader", { name: "Custo" }).closest("table")
      ?.querySelector("tbody tr td:last-child") as HTMLTableCellElement;
    const input = within(costCell).getByRole("textbox", { name: `Custo de ${ITEM.title}` });

    fireEvent.change(input, { target: { value: "350" } });
    fireEvent.blur(input);

    await waitFor(() => expect(onItemUpdated).toHaveBeenCalledWith(updated));
    expect(within(costCell).getByRole("status").textContent).toContain("Salvo");
  });

  it("mantém o erro de atualização ao lado do campo editado", async () => {
    let rejectRequest: ((reason?: unknown) => void) | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(
        () =>
          new Promise((_resolve, reject) => {
            rejectRequest = reject;
          }),
      ),
    );

    const { container } = render(
      <ProductsTable items={[ITEM]} onItemUpdated={vi.fn()} canWrite />,
    );
    const costCell = container.querySelector(
      "table tbody tr td:last-child",
    ) as HTMLTableCellElement;
    const input = within(costCell).getByRole("textbox", {
      name: `Custo de ${ITEM.title}`,
    });

    fireEvent.change(input, { target: { value: "350" } });
    fireEvent.blur(input);
    expect(within(costCell).getByRole("status").textContent).toContain(
      "Salvando",
    );

    rejectRequest?.(new Error("falha simulada"));
    await waitFor(() =>
      expect(within(costCell).getByRole("status").textContent).toContain(
        "Tente novamente",
      ),
    );
  });
});
