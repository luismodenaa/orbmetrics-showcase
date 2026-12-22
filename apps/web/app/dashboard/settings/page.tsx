"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";
import { ProfileForm } from "./_components/profile-form";
import { PrivacyForm } from "./_components/privacy-form";
import { SalesDigestPreferencesForm } from "./_components/sales-digest-preferences-form";
import { NotificationPreferencesForm } from "./_components/notification-preferences-form";
import { WebPushPreferencesCard } from "./_components/web-push-preferences-card";

const TABS = [
  { id: "perfil", label: "Perfil" },
  { id: "privacidade", label: "Privacidade" },
  { id: "parametrizacoes", label: "Notificações" },
] as const;

type Tab = (typeof TABS)[number]["id"];

function isTab(value: string | null): value is Tab {
  return TABS.some((tab) => tab.id === value);
}

export default function SettingsPage() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tabFromUrl = searchParams.get("tab");
  const selectedTab = isTab(tabFromUrl) ? tabFromUrl : "perfil";
  const [activeTab, setActiveTab] = useState<Tab>(selectedTab);

  useEffect(() => {
    setActiveTab(selectedTab);
  }, [selectedTab]);

  useEffect(() => {
    if (tabFromUrl === "mcp") router.replace("/dashboard/mcp");
  }, [router, tabFromUrl]);

  function handleTabChange(tab: Tab) {
    setActiveTab(tab);

    const params = new URLSearchParams(searchParams.toString());
    if (tab === "perfil") {
      params.delete("tab");
    } else {
      params.set("tab", tab);
    }

    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  if (tabFromUrl === "mcp") return null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Configurações</h1>
        <p className="text-muted-foreground text-sm mt-0.5">
          {activeTab === "parametrizacoes"
            ? "Defina o que chega no celular e no e-mail."
            : "Gerencie as informações da sua conta."}
        </p>
      </div>

      {/* Tab switcher */}
      <div role="group" aria-label="Seções de configuração" className="flex flex-wrap items-center gap-1 bg-muted rounded-lg p-1 w-fit max-w-full">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={activeTab === t.id}
            onClick={() => handleTabChange(t.id)}
            className={cn(
              "cursor-pointer px-3 py-1.5 text-xs font-medium rounded-md transition-colors shrink-0",
              activeTab === t.id
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Content */}
      <div
        className={cn(
          "w-full",
          activeTab === "parametrizacoes" ? "max-w-2xl" : "max-w-xl",
        )}
      >
        {activeTab === "perfil" && <ProfileForm />}
        {activeTab === "privacidade" && <PrivacyForm />}
        {activeTab === "parametrizacoes" && (
          <div className="space-y-8">
            <WebPushPreferencesCard />
            <NotificationPreferencesForm />
            <SalesDigestPreferencesForm />
          </div>
        )}
      </div>
    </div>
  );
}
