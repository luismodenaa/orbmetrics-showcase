import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { RevenueAttribution } from "@/app/dashboard/ads/_components/ads-overview-tab";

describe("atribuição de receita multicanal", () => {
  afterEach(cleanup);
  it("mantém a receita Ads e marca as parcelas orgânicas ausentes", () => {
    render(
      <RevenueAttribution
        breakdown={{
          adsAmount: 100,
          organicWithAds: null,
          organicWithoutAds: null,
        }}
      />,
    );

    expect(screen.getAllByText("Indisponível")).toHaveLength(2);
    expect(screen.getByText("Receita analisada")).not.toBeNull();
    expect(screen.queryByText(/R\$\s*0,00/)).toBeNull();
  });

  it("mostra empty state quando as parcelas disponíveis são zero", () => {
    render(
      <RevenueAttribution
        breakdown={{
          adsAmount: 0,
          organicWithAds: null,
          organicWithoutAds: null,
        }}
      />,
    );

    expect(screen.getByText("Sem receita para decompor neste período.")).not.toBeNull();
  });

  it("calcula participação somente entre parcelas disponíveis", () => {
    render(
      <RevenueAttribution
        breakdown={{
          adsAmount: 100,
          organicWithAds: 50,
          organicWithoutAds: 50,
        }}
      />,
    );

    expect(screen.getByText("50.0% do total analisado")).not.toBeNull();
    expect(screen.getAllByText("25.0% do total analisado")).toHaveLength(2);
    expect(screen.queryByText("Indisponível")).toBeNull();
  });
});
