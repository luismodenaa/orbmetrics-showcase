import { redirect } from "next/navigation";

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function firstParam(
  value: string | string[] | undefined,
): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

export default async function SetupTaxRedirectPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const accountId = firstParam(params.accountId);
  const marketplace = firstParam(params.marketplace);
  const connected = firstParam(params.connected);

  const query = new URLSearchParams();
  if (accountId) query.set("setupTax", accountId);
  if (marketplace) query.set("marketplace", marketplace);
  if (connected === "true" || connected === "1") query.set("connected", "1");

  const qs = query.toString();
  redirect(qs ? `/dashboard/marketplaces?${qs}` : "/dashboard/marketplaces");
}
