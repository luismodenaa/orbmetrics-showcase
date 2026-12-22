import { useState } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { RolePermissionEditor } from "@/app/dashboard/equipe/_components/role-permission-editor";
import type { RolePermissions } from "@/lib/types/team";

afterEach(cleanup);

function Editor({ initial = {} }: { initial?: RolePermissions }) {
  const [permissions, setPermissions] = useState(initial);
  return <>
    <RolePermissionEditor permissions={permissions} onChange={setPermissions} />
    <output data-testid="permissions">{JSON.stringify(permissions)}</output>
  </>;
}

describe("RolePermissionEditor", () => {
  it("starts a new role with areas disabled, then grants read or write", () => {
    render(<Editor />);
    const row = screen.getByText("Dashboard Geral").closest("li")!;
    const read = within(row).getByRole("button", { name: "Somente visualização" });
    expect((read as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(row).getByRole("switch"));
    expect(JSON.parse(screen.getByTestId("permissions").textContent!)).toMatchObject({
      "dashboard.overview": { access: "read" },
    });
    fireEvent.click(within(row).getByRole("button", { name: "Visualização e edição" }));
    expect(JSON.parse(screen.getByTestId("permissions").textContent!)).toMatchObject({
      "dashboard.overview": { access: "write" },
    });
  });

  it("preserves disabled areas while editing an existing role", () => {
    render(<Editor initial={{
      "dashboard.overview": { access: "none" },
      "sales.orders": { access: "write", hiddenMetrics: ["profit"] },
    }} />);
    const dashboard = screen.getByText("Dashboard Geral").closest("li")!;
    const orders = screen.getByText("Pedidos").closest("li")!;
    expect((within(dashboard).getByRole("switch") as HTMLButtonElement).getAttribute("aria-checked")).toBe("false");
    fireEvent.click(within(orders).getByRole("switch"));
    expect(JSON.parse(screen.getByTestId("permissions").textContent!)).toMatchObject({
      "dashboard.overview": { access: "none" },
      "sales.orders": { access: "none", hiddenMetrics: ["profit"] },
    });
  });

  it("applies both access levels to a module and can disable it again", () => {
    render(<Editor />);
    const sales = screen.getByRole("region", { name: "Vendas" });
    fireEvent.click(within(sales).getByRole("button", { name: "Todas: visualização" }));
    expect(JSON.parse(screen.getByTestId("permissions").textContent!)).toMatchObject({
      "sales.orders": { access: "read" },
      "sales.analysis": { access: "read" },
    });
    fireEvent.click(within(sales).getByRole("button", { name: "Todas: edição" }));
    expect(JSON.parse(screen.getByTestId("permissions").textContent!)).toMatchObject({
      "sales.orders": { access: "write" },
      "sales.analysis": { access: "write" },
    });
    fireEvent.click(within(sales).getByRole("button", { name: "Desabilitar todas" }));
    expect(JSON.parse(screen.getByTestId("permissions").textContent!)).toMatchObject({
      "sales.orders": { access: "none" },
      "sales.analysis": { access: "none" },
    });
  });
});
