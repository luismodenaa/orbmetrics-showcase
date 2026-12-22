import { NextRequest, NextResponse } from "next/server";
import {
  deleteAdsCampaignGoal,
  updateAdsCampaignGoal,
  type AdsCampaignGoalMutationPayload,
} from "@/lib/api/ads";
import { requireAuthCookie, USER_TOKEN_COOKIE } from "@/lib/auth-route-security";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const auth = requireAuthCookie(request, USER_TOKEN_COOKIE);
  if ("response" in auth) {
    return auth.response;
  }

  const { campaignId } = await params;

  try {
    const payload = (await request.json()) as AdsCampaignGoalMutationPayload;
    const data = await updateAdsCampaignGoal(campaignId, payload);
    return NextResponse.json(data);
  } catch (err: unknown) {
    const status = (err as { status?: number }).status ?? 500;
    return NextResponse.json({ error: "Erro ao salvar meta da campanha" }, { status });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const auth = requireAuthCookie(request, USER_TOKEN_COOKIE);
  if ("response" in auth) {
    return auth.response;
  }

  const { campaignId } = await params;
  const marketplaceAccountId = request.nextUrl.searchParams.get("marketplaceAccountId");
  if (!marketplaceAccountId) {
    return NextResponse.json({ error: "Informe marketplaceAccountId" }, { status: 400 });
  }

  try {
    await deleteAdsCampaignGoal(campaignId, marketplaceAccountId);
    return new NextResponse(null, { status: 204 });
  } catch (err: unknown) {
    const status = (err as { status?: number }).status ?? 500;
    return NextResponse.json({ error: "Erro ao remover meta da campanha" }, { status });
  }
}
