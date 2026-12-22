import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import SettingsPage from "@/app/dashboard/settings/page";

const mocks = vi.hoisted(() => ({ replace: vi.fn(), search: new URLSearchParams() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace }),
  usePathname: () => "/dashboard/settings",
  useSearchParams: () => mocks.search,
}));
vi.mock("@/app/dashboard/settings/_components/profile-form", () => ({ ProfileForm: () => <div>Perfil simulado</div> }));
vi.mock("@/app/dashboard/settings/_components/privacy-form", () => ({ PrivacyForm: () => <div>Privacidade simulada</div> }));
vi.mock("@/app/dashboard/settings/_components/sales-digest-preferences-form", () => ({ SalesDigestPreferencesForm: () => <div>Resumo simulado</div> }));
vi.mock("@/app/dashboard/settings/_components/notification-preferences-form", () => ({ NotificationPreferencesForm: () => <div>Notificações simuladas</div> }));
vi.mock("@/app/dashboard/settings/_components/web-push-preferences-card", () => ({ WebPushPreferencesCard: () => <div>Push simulado</div> }));
describe("SettingsPage MCP migration", () => {
  it("redirects the old MCP deep link to its own page", () => {
    mocks.search = new URLSearchParams("tab=mcp");
    render(<SettingsPage />);
    expect(mocks.replace).toHaveBeenCalledWith("/dashboard/mcp");
    expect(screen.queryByRole("button", { name: "MCP" })).toBeNull();
    expect(screen.queryByText("Perfil simulado")).toBeNull();
  });
});
