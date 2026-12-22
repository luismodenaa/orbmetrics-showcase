import { redirect } from "next/navigation";

interface IPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function LegacyProductsAnalysisPage({
  searchParams,
}: IPageProps) {
  const params = await searchParams;
  const query = new URLSearchParams();

  for (const [key, value] of Object.entries(params)) {
    if (Array.isArray(value)) {
      value.forEach((entry) => query.append(key, entry));
    } else if (value !== undefined) {
      query.set(key, value);
    }
  }

  const suffix = query.toString();
  redirect(`/dashboard/vendas/analise${suffix ? `?${suffix}` : ""}`);
}
