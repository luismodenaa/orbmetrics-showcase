"use client";

import { useState, useEffect } from "react";
import { useAuthStore } from "@/store/auth.store";
import type { SellerReputationData } from "@/lib/types/dashboard";

interface SellerGreetingProps {
  reputation: SellerReputationData[];
}

function getGreeting(name: string): string {
  const hour = new Date().getHours();
  const firstName = name.split(" ")[0];

  const morningMessages = [
    `Bom dia, ${firstName}!`,
    `Hora de vender, ${firstName}!`,
  ];
  const afternoonMessages = [
    `Boa tarde, ${firstName}!`,
    `De volta ao trabalho, ${firstName}!`,
  ];
  const eveningMessages = [
    `Boa noite, ${firstName}!`,
    `Ainda por aqui, ${firstName}?`,
  ];

  let pool: string[];
  if (hour >= 5 && hour < 12) {
    pool = morningMessages;
  } else if (hour >= 12 && hour < 18) {
    pool = afternoonMessages;
  } else {
    pool = eveningMessages;
  }

  // Deterministic per-day pick (avoids hydration mismatch)
  const dayOfYear = Math.floor(
    (Date.now() - new Date(new Date().getFullYear(), 0, 0).getTime()) / 86400000,
  );
  return pool[dayOfYear % pool.length];
}

export function SellerGreeting({ reputation: _reputation }: SellerGreetingProps) {
  const user = useAuthStore((s) => s.user);
  const [greeting, setGreeting] = useState<string | null>(null);

  useEffect(() => {
    if (user?.name) {
      setGreeting(getGreeting(user.name));
    }
  }, [user?.name]);

  if (!greeting) return null;

  // Split greeting into the text before the name and the name itself
  const firstName = user?.name?.split(" ")[0] ?? "";
  const nameIndex = greeting.lastIndexOf(firstName);
  const beforeName = nameIndex >= 0 ? greeting.slice(0, nameIndex) : greeting;
  const afterName = nameIndex >= 0 ? greeting.slice(nameIndex + firstName.length) : "";

  return (
    <div className="flex items-center gap-1">
      <p className="text-lg font-bold tracking-tight text-foreground">
        {beforeName}
        <span className="text-primary">{firstName}</span>
        {afterName}
      </p>
    </div>
  );
}
