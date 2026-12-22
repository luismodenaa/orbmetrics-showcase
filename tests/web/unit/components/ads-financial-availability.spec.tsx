import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { AdsProfitCompositionPanel } from "@/app/dashboard/ads/_components/ads-profit-composition";

describe("métricas financeiras de Ads indisponíveis", () => {
  afterEach(cleanup);

  it("expõe Indisponível em vez de zero na composição do lucro", () => {
    render(
      <AdsProfitCompositionPanel
        breakdown={{
          totalRevenue: 100,
          productCost: 30,
          adSpend: 20,
          fees: null,
          shipping: null,
          accountTax: null,
          netProfit: null,
        }}
        missingCost={false}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Ver composição/i }));

    expect(screen.getAllByText("Indisponível")).toHaveLength(4);
    expect(screen.queryByText(/R\$\s*0,00/)).toBeNull();
  });

  it.each([
    { netProfit: -10, expected: /Ocultar/i },
    { netProfit: 10, expected: /Ver composição/i },
  ])("preserva o estado de expansão para lucro $netProfit", ({ netProfit, expected }) => {
    render(
      <AdsProfitCompositionPanel
        breakdown={{
          totalRevenue: 100,
          productCost: 30,
          adSpend: 20,
          fees: 10,
          shipping: 5,
          accountTax: 5,
          netProfit,
        }}
        missingCost={false}
      />,
    );

    expect(screen.getAllByRole("button", { name: expected })).toHaveLength(1);
  });
});
