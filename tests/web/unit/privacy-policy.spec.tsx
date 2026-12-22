import { cleanup, render, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import PrivacyPolicyPage from "@/app/politica-de-privacidade/page";

vi.mock("@/app/(marketing)/_components/navbar", () => ({ Navbar: () => null }));
vi.mock("@/app/(marketing)/_components/footer", () => ({ Footer: () => null }));

afterEach(cleanup);

it("informa que o replay inclui o dashboard, mascara os campos e pode ser desativado pelo rodapé", () => {
  const { container } = render(<PrivacyPolicyPage />);
  const cookies = within(container.querySelector<HTMLElement>("#cookies")!);
  expect(cookies.getByText(/área autenticada quando a análise está habilitada/)).toBeTruthy();
  expect(cookies.getByText(/Os campos de formulário são mascarados/)).toBeTruthy();
  expect(cookies.getByText(/Definir cookies.*no rodapé/)).toBeTruthy();
});
