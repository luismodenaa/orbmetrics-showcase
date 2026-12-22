import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { RevenueForecastErrorState } from "../../../../apps/web/app/dashboard/previsao/_components/revenue-forecast-error-state";

afterEach(cleanup);

describe("RevenueForecastErrorState", () => {
  for (const [status, title] of [
    [403, "Faturamento indisponível para esta função"],
    [400, "Filtros inválidos"],
    [503, "Não foi possível carregar a previsão"],
    [null, "Não foi possível carregar a previsão"],
  ] as const) {
    it(`explica falha ${status ?? "de rede"}`, () => {
      render(<RevenueForecastErrorState status={status} />);
      expect(screen.getByRole("alert")).toBeTruthy();
      expect(screen.getByText(title)).toBeTruthy();
      if (status === 403) {
        expect(screen.getByText(/Peça ao dono da conta acesso/)).toBeTruthy();
      } else {
        expect(screen.getByText(/Revise os filtros ou tente novamente/)).toBeTruthy();
      }
    });
  }
});
