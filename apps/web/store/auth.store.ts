"use client";

import { create } from "zustand";
import type { RolePermissions } from "@/lib/types/team";
import type { BillingAccessPlan, BillingPlan } from "@/lib/billing-plans";
import type { SubscriptionAccessView } from "@/lib/billing-access";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  phoneNumber?: string | null;
  timezone?: string;
  isMember?: boolean;
  ownerId?: string | null;
  permissions?: RolePermissions | null;
  ownerName?: string | null;
  authPurpose?: "user_access" | "support_access";
  subscription?: (SubscriptionAccessView & {
    allowed: boolean;
    plan: BillingPlan;
    accessPlan: BillingAccessPlan;
  }) | null;
}

interface AuthStore {
  user: AuthUser | null;
  setUser: (user: AuthUser) => void;
  clearUser: () => void;
}

export const useAuthStore = create<AuthStore>((set) => ({
  user: null,
  setUser: (user) => set({ user }),
  clearUser: () => set({ user: null }),
}));
