import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@svg-maps/brazil", () => ({
  default: {
    viewBox: "0 0 100 100",
    locations: [
      { id: "sp", name: "São Paulo", path: "M0 0h50v100H0z" },
      { id: "rj", name: "Rio de Janeiro", path: "M50 0h50v100H50z" },
      { id: "mg", name: "Minas Gerais", path: "M25 0h50v100H25z" },
    ],
  },
}));

import { SalesByStateMap } from "@/app/dashboard/_components/sales-by-state-map";

afterEach(cleanup);

describe("SalesByStateMap", () => {
  it("explica o estado vazio sem inventar cobertura", () => {
    render(
      <SalesByStateMap
        data={{
          states: [],
          totals: { revenue: 0, orders: 0, totalUnits: 0 },
          unidentifiedOrders: [],
        }}
      />,
    );
    expect(
      screen.getByText("Ainda não há vendas com UF identificada"),
    ).toBeTruthy();

    cleanup();
    render(<SalesByStateMap data={null} />);
    expect(
      screen.getByText("Ainda não há vendas com UF identificada"),
    ).toBeTruthy();
  });

  it("alterna a métrica e permite selecionar um estado pelo mapa", () => {
    render(
      <SalesByStateMap
        data={{
          states: [
            { stateCode: "SP", revenue: 100, orders: 2, totalUnits: 3 },
            { stateCode: "RJ", revenue: 50, orders: 4, totalUnits: 5 },
          ],
          totals: { revenue: 150, orders: 6, totalUnits: 8 },
          unidentifiedOrders: [],
        }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Pedidos" }));
    expect(
      screen.getByLabelText("Rio de Janeiro: 4"),
    ).toBeTruthy();

    fireEvent.click(screen.getByLabelText("São Paulo: 2"));
    expect(screen.getByText("2 pedidos, 3 unidades")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Unidades" }));
    expect(screen.getByLabelText("Rio de Janeiro: 5")).toBeTruthy();

    fireEvent.focus(screen.getByLabelText("São Paulo: 3"));
    fireEvent.keyDown(screen.getByLabelText("Rio de Janeiro: 5"), {
      key: "Enter",
    });
    expect(screen.getByText("4 pedidos, 5 unidades")).toBeTruthy();

    expect(screen.getByLabelText("Minas Gerais: 0").getAttribute("tabindex")).toBe(
      "-1",
    );
  });

  it("informa por marketplace os pedidos sem localização", () => {
    render(
      <SalesByStateMap
        data={{
          states: [
            { stateCode: "SP", revenue: 100, orders: 2, totalUnits: 2 },
          ],
          totals: { revenue: 100, orders: 2, totalUnits: 2 },
          unidentifiedOrders: [
            { marketplace: "SHOPEE", orders: 4 },
            { marketplace: "MERCADO_LIVRE", orders: 1 },
            { marketplace: "TIKTOK_SHOP", orders: 2 },
          ],
        }}
      />,
    );

    expect(
      screen.getByText(
        "Localização não informada no período: Shopee (4 pedidos), Mercado Livre (1 pedido), TIKTOK SHOP (2 pedidos). O mapa considera somente vendas com UF identificada.",
      ),
    ).toBeTruthy();
  });

  it("mantém o aviso quando nenhuma venda do período tem UF", () => {
    render(
      <SalesByStateMap
        data={{
          states: [],
          totals: { revenue: 0, orders: 0, totalUnits: 0 },
          unidentifiedOrders: [{ marketplace: "SHOPEE", orders: 4 }],
        }}
      />,
    );

    expect(screen.getByText(/Shopee \(4 pedidos\)/)).toBeTruthy();
    expect(
      screen.getByText("Ainda não há vendas com UF identificada"),
    ).toBeTruthy();
  });
});
