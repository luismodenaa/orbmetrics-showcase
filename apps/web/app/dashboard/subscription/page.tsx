import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  SubscriptionManagement,
  type SubscriptionManagementOverview,
} from "./_components/subscription-management";
import { SubscriptionLoadError } from "./_components/subscription-load-error";

export const metadata: Metadata = {
  title: "Assinatura — OrbMetrics",
  robots: { index: false, follow: false },
};

export default async function DashboardSubscriptionPage() {
  const token = (await cookies()).get("orbmetrics_token")?.value;
  if (!token) redirect("/login?next=/dashboard/subscription");

  let response: Response;
  try {
    response = await fetch(`${process.env.BACKEND_URL}/billing/me`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
  } catch {
    return <SubscriptionLoadError />;
  }

  if (response.status === 401 || response.status === 403) {
    redirect("/api/auth/logout/invalidate");
  }
  if (!response.ok) return <SubscriptionLoadError status={response.status} />;

  let initialOverview: SubscriptionManagementOverview;
  try {
    initialOverview = (await response.json()) as SubscriptionManagementOverview;
  } catch {
    return <SubscriptionLoadError />;
  }

  return <SubscriptionManagement initialOverview={initialOverview} />;
}
