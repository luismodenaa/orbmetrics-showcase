import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NotificationPreferencesForm } from "@/app/dashboard/settings/_components/notification-preferences-form";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("NotificationPreferencesForm", () => {
  it("defaults older responses to gross sale amount and persists contribution choice", async () => {
    const calls: Array<{ method?: string; body?: string }> = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, options?: { method?: string; body?: string }) => {
      calls.push(options ?? {});
      return {
        ok: true,
        json: async () => options?.method === "PATCH"
          ? { promotionInviteNotificationsEnabled: true, salePushNotificationsEnabled: true, notificationTone: "SERIOUS", saleNotificationValue: "CONTRIBUTION_MARGIN" }
          : { promotionInviteNotificationsEnabled: true, salePushNotificationsEnabled: true, notificationTone: "SERIOUS" },
      };
    }));
    render(<NotificationPreferencesForm />);
    const gross = await screen.findByRole("radio", { name: /Valor bruto da venda/i });
    expect((gross as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: /Margem de contribuição/i }));
    await waitFor(() => expect(calls.some((call) => call.method === "PATCH")).toBe(true));
    expect(JSON.parse(calls.find((call) => call.method === "PATCH")!.body!)).toMatchObject({
      saleNotificationValue: "CONTRIBUTION_MARGIN",
    });
    await waitFor(() => expect((screen.getByRole("radio", { name: /Margem de contribuição/i }) as HTMLInputElement).checked).toBe(true));
  });

  it("keeps the saved selection when a preference update fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_url: string, options?: { method?: string }) => ({
      ok: options?.method !== "PATCH",
      json: async () => options?.method === "PATCH"
        ? { message: "Falha ao salvar" }
        : { salePushNotificationsEnabled: true, saleNotificationValue: "GROSS_AMOUNT", notificationTone: "SERIOUS" },
    })));
    render(<NotificationPreferencesForm />);
    const contribution = await screen.findByRole("radio", { name: /Margem de contribuição/i });
    fireEvent.click(contribution);
    await screen.findByText("Falha ao salvar");
    expect((screen.getByRole("radio", { name: /Valor bruto da venda/i }) as HTMLInputElement).checked).toBe(true);
  });

  it("loads contribution preference and can switch back to gross", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_url: string, options?: { method?: string }) => ({
      ok: true,
      json: async () => options?.method === "PATCH"
        ? { salePushNotificationsEnabled: true, saleNotificationValue: "GROSS_AMOUNT", notificationTone: "CASUAL" }
        : { salePushNotificationsEnabled: true, saleNotificationValue: "CONTRIBUTION_MARGIN", notificationTone: "CASUAL" },
    })));
    render(<NotificationPreferencesForm />);
    const contribution = await screen.findByRole("radio", { name: /Margem de contribuição/i });
    expect((contribution as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: /Valor bruto da venda/i }));
    await waitFor(() => expect((screen.getByRole("radio", { name: /Valor bruto da venda/i }) as HTMLInputElement).checked).toBe(true));
  });

  it("restores the selection after a network failure", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_url: string, options?: { method?: string }) => {
      if (options?.method === "PATCH") throw new Error("network");
      return { ok: true, json: async () => ({ salePushNotificationsEnabled: true, saleNotificationValue: "GROSS_AMOUNT" }) };
    }));
    render(<NotificationPreferencesForm />);
    await screen.findByRole("radio", { name: /Margem de contribuição/i });
    fireEvent.click(screen.getByRole("radio", { name: /Margem de contribuição/i }));
    await screen.findByText("Erro de conexão.");
    expect((screen.getByRole("radio", { name: /Valor bruto da venda/i }) as HTMLInputElement).checked).toBe(true);
  });
});
