"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { cn } from "@/lib/utils";

const tabs = [
  { label: "Overview", href: "/admin" },
  { label: "Workers", href: "/admin/workers" },
  { label: "Schedulers", href: "/admin/schedulers" },
  { label: "Eventos", href: "/admin/events" },
  { label: "Execuções", href: "/admin/observability" },
  { label: "Auditoria", href: "/admin/audit" },
  { label: "Usuários", href: "/admin/users" },
  { label: "Billing", href: "/admin/billing" },
  { label: "Afiliados", href: "/admin/affiliates" },
  { label: "E-mails", href: "/admin/emails" },
  { label: "Notificações", href: "/admin/notifications" },
  { label: "Comunicados", href: "/admin/announcements" },
  { label: "Suporte", href: "/admin/suporte" },
];

interface AdminNavProps {
  adminEmail: string;
}

export function AdminNav({ adminEmail }: AdminNavProps) {
  const pathname = usePathname();
  const router = useRouter();

  async function handleLogout() {
    await fetch("/api/auth/admin-logout", { method: "POST" });
    router.push("/admin/login");
  }

  return (
    <nav className="sticky top-0 z-20 border-b border-[#24313a] bg-[linear-gradient(180deg,#111a21_0%,#0d1318_100%)] backdrop-blur">
      <div className="mx-auto flex h-16 max-w-[1600px] items-center px-6">
        <div className="mr-6 flex items-center gap-3 border-r border-[#24313a] pr-6">
          <div className="h-2.5 w-2.5 rounded-sm bg-[#d95f3f]" />
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.26em] text-[#d95f3f]">
              OrbMetrics Admin
            </p>
            <p className="text-xs text-[#7e919d]">Operação, filas e observabilidade</p>
          </div>
        </div>
        <div className="flex flex-1 gap-1 overflow-x-auto">
          {tabs.map((tab) => {
            const isActive =
              tab.href === "/admin"
                ? pathname === tab.href
                : pathname.startsWith(tab.href);
            return (
              <Link
                key={tab.href}
                href={tab.href}
                className={cn(
                  "rounded-full px-4 py-2 text-sm transition-colors",
                  isActive
                    ? "bg-[#183342] text-white"
                    : "text-[#94a7b3] hover:bg-[#132028] hover:text-white",
                )}
              >
                {tab.label}
              </Link>
            );
          })}
        </div>
        <div className="ml-6 flex items-center gap-3 border-l border-[#24313a] pl-6">
          <div className="flex items-center gap-2 rounded-full border border-[#28414f] bg-[#11202a] px-3 py-1.5">
            <div className="h-2 w-2 rounded-full bg-[#55d18a]" />
            <span className="text-sm font-medium text-[#d9e6ed]">{adminEmail}</span>
          </div>
          <button
            onClick={() => void handleLogout()}
            className="text-sm text-[#8ca0ab] transition-colors hover:text-white"
          >
            Sair
          </button>
        </div>
      </div>
    </nav>
  );
}
