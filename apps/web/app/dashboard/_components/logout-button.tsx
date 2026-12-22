"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuthStore } from "@/store/auth.store";
import { resetPosthogIdentity } from "@/lib/analytics-vendors";

export function LogoutButton() {
  const router = useRouter();
  const clearUser = useAuthStore((s) => s.clearUser);
  const [loading, setLoading] = useState(false);

  async function handleLogout() {
    setLoading(true);
    await fetch("/api/auth/logout", { method: "POST" });
    await resetPosthogIdentity();
    clearUser();
    router.push("/login");
  }

  return (
    <Button
      variant="ghost"
      size="sm"
      className="w-full justify-start text-muted-foreground hover:text-foreground"
      onClick={handleLogout}
      disabled={loading}
    >
      <LogOut className="w-4 h-4 mr-2" />
      Sair
    </Button>
  );
}
