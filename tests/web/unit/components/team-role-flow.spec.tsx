import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import EquipePage from "@/app/dashboard/equipe/page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function setup(roles: unknown[]) {
  const writes: Array<{ url: string; method: string; body: { name: string; permissions: Record<string, { access: string }> } }> = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, options?: { method?: string; body?: string }) => {
    if (options?.method) {
      writes.push({ url, method: options.method, body: JSON.parse(options.body ?? "{}") });
      return { ok: true, json: async () => ({}) };
    }
    return {
      ok: true,
      json: async () => url === "/api/team/roles" ? roles : { members: [], invites: [] },
    };
  }));
  return writes;
}

describe("role creation and editing", () => {
  it("creates a role with enabled read access and disabled other areas", async () => {
    const writes = setup([]);
    render(<EquipePage />);
    fireEvent.click(await screen.findByRole("button", { name: "Nova função" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Nome da função"), { target: { value: "Atendimento" } });
    fireEvent.click(within(dialog).getByRole("switch", { name: "Habilitar Dashboard Geral" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Criar função" }));
    await waitFor(() => expect(writes.length).toBe(1));
    expect(writes[0]).toMatchObject({
      url: "/api/team/roles",
      method: "POST",
      body: {
        name: "Atendimento",
        permissions: { "dashboard.overview": { access: "read" } },
      },
    });
    expect(writes[0].body.permissions["sales.orders"]).toBeUndefined();
  });

  it("edits a role without granting access to previously disabled areas", async () => {
    const writes = setup([{
      id: "role-1",
      ownerId: "owner-1",
      name: "Financeiro",
      permissions: {
        "dashboard.overview": { access: "none" },
        "financial.entries": { access: "read" },
      },
      createdAt: "2026-09-01T00:00:00.000Z",
    }]);
    render(<EquipePage />);
    fireEvent.click(await screen.findByTitle("Editar função"));
    const dialog = screen.getByRole("dialog");
    expect((within(dialog).getByRole("switch", { name: "Habilitar Dashboard Geral" }) as HTMLButtonElement).getAttribute("aria-checked")).toBe("false");
    fireEvent.click(within(dialog).getByRole("button", { name: "Salvar alterações" }));
    await waitFor(() => expect(writes.length).toBe(1));
    expect(writes[0]).toMatchObject({
      url: "/api/team/roles/role-1",
      method: "PATCH",
      body: { permissions: {
        "dashboard.overview": { access: "none" },
        "financial.entries": { access: "read" },
      } },
    });
  });
});
