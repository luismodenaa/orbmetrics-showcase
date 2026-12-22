export async function arePublicPlansV2Available(): Promise<boolean> {
  if (!process.env.BACKEND_URL) return false;

  try {
    const response = await fetch(`${process.env.BACKEND_URL}/billing/public-offer`, {
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(1500),
    });
    if (!response.ok) return false;
    const offer = await response.json();
    return offer?.plansV2Available === true;
  } catch {
    return false;
  }
}
