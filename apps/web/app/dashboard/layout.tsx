import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { Sidebar } from "./_components/sidebar";
import { AppTopbar } from "./_components/app-topbar";
import { ModuleSubnav } from "./_components/module-subnav";
import { AuthGuard } from "./_components/auth-guard";
import { DashboardRouteGuard } from "./_components/dashboard-route-guard";
import { PwaPushBootstrap } from "./_components/pwa-push-bootstrap";
import { SalesDigestReportDialog } from "./_components/sales-digest-report-dialog";
import { InAppAnnouncementDialog } from "./_components/in-app-announcement-dialog";
import type { BillingAccessPlan, BillingPlan } from "@/lib/billing-plans";
import type { SubscriptionAccessView } from "@/lib/billing-access";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};
import type { RolePermissions } from "@/lib/permissions";

type DashboardUser = {
  id: string;
  name: string;
  email: string;
  phoneNumber?: string | null;
  timezone?: string;
  isMember?: boolean;
  permissions?: RolePermissions | null;
  ownerName?: string | null;
  authPurpose?: "user_access" | "support_access";
  subscription?: SubscriptionAccessView & {
    allowed: boolean;
    plan: BillingPlan;
    accessPlan: BillingAccessPlan;
  };
};

const DASHBOARD_CONTENT_CLASS_NAME =
  "mx-auto w-full max-w-[2400px] px-4 py-6 pb-24 sm:px-5 lg:px-6 lg:pb-8 min-[1800px]:px-8 min-[2400px]:px-10";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const cookieStore = await cookies();
  const token = cookieStore.get("orbmetrics_token")?.value;

  if (!token) redirect("/login");

  let initialUser: DashboardUser | null = null;
  let isSupportAccess = false;

  try {
    const encodedPayload = token.split(".")[1];
    if (encodedPayload) {
      const payload = JSON.parse(
        Buffer.from(encodedPayload, "base64url").toString("utf-8"),
      ) as Record<string, unknown>;
      isSupportAccess = payload.purpose === "support_access";
    }
  } catch {
    // O backend abaixo continua sendo a fonte de verdade da autenticação.
  }

  // Valida se o token ainda é aceito pelo backend — não apenas se existe.
  // Em caso de falha, limpa o cookie via POST client-side antes de voltar ao login.
  try {
    const res = await fetch(`${process.env.BACKEND_URL}/users/me`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (res.status === 401 || res.status === 403) {
      redirect("/api/auth/logout/invalidate");
    }
    if (res.ok) {
      initialUser = (await res.json()) as DashboardUser;
      isSupportAccess = initialUser.authPurpose === "support_access";
    }
  } catch {
    // Falha transitória do backend não deve limpar o cookie do usuário.
  }

  // O DashboardRouteGuard lê a rota atual e aplica permissões e billing.
  // O layout pode ser reutilizado durante a navegação com um pathname antigo.

  return (
    <div className="flex h-dvh overflow-hidden bg-background">
      <a
        href="#main-content"
        className="fixed left-3 top-3 z-70 -translate-y-20 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-transform focus:translate-y-0"
      >
        Pular para o conteúdo
      </a>
      <AuthGuard />
      {!isSupportAccess && <PwaPushBootstrap />}
      {!isSupportAccess && <SalesDigestReportDialog />}
      {!isSupportAccess && <InAppAnnouncementDialog />}
      <Sidebar initialUser={initialUser} />
      <div className="flex min-w-0 flex-1 flex-col">
        <AppTopbar initialUser={initialUser} />
        <main id="main-content" className="min-w-0 flex-1 overflow-x-hidden overflow-y-auto">
          <div className={DASHBOARD_CONTENT_CLASS_NAME}>
            {isSupportAccess && (
              <div
                role="status"
                className="mb-5 flex flex-col gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-amber-950 dark:text-amber-100 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-start gap-3">
                  <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <div>
                    <p className="text-sm font-semibold">Modo suporte ativo</p>
                    <p className="text-xs opacity-80">
                      Acessando a conta de {initialUser?.name ?? initialUser?.email ?? "usuário"}.
                      Acesso somente leitura; a sessão expira em até 10 minutos.
                    </p>
                  </div>
                </div>
                <form action="/api/auth/support-access/end" method="post">
                  <button
                    type="submit"
                    className="inline-flex h-8 w-full items-center justify-center rounded-md border border-amber-500/40 bg-background/70 px-3 text-xs font-medium transition-colors hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 sm:w-auto"
                  >
                    Encerrar acesso
                  </button>
                </form>
              </div>
            )}
            <ModuleSubnav initialUser={initialUser} />
            <DashboardRouteGuard initialUser={initialUser}>
              {children}
            </DashboardRouteGuard>
          </div>
        </main>
      </div>
    </div>
  );
}
