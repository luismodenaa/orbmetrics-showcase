import { redirect } from "next/navigation";

export default async function SubscriptionPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const payment = params.payment === "processing" ? "?payment=processing" : "";
  redirect(`/dashboard/subscription${payment}`);
}
