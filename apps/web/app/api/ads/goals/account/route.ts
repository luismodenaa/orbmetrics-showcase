import { NextRequest, NextResponse } from "next/server";
import {
  deleteAdsAccountGoal,
  updateAdsAccountGoal,
  type AdsGoalMutationPayload,
} from "@/lib/api/ads";
import { requireAuthCookie, USER_TOKEN_COOKIE } from "@/lib/auth-route-security";

export async function PATCH(request: NextRequest) {
  const auth = requireAuthCookie(request, USER_TOKEN_COOKIE);
  if ("response" in auth) {
    return auth.response;
  }

  try {
    const payload = (await request.json()) as AdsGoalMutationPayload;
    const data = await updateAdsAccountGoal(payload);
    return NextResponse.json(data);
  } catch (err: unknown) {
    const status = (err as { status?: number }).status ?? 500;
    return NextResponse.json({ error: "Erro ao salvar meta da conta" }, { status });
  }
}

export async function DELETE(request: NextRequest) {
  const auth = requireAuthCookie(request, USER_TOKEN_COOKIE);
  if ("response" in auth) {
    return auth.response;
  }

  const marketplaceAccountId = request.nextUrl.searchParams.get("marketplaceAccountId");
  if (!marketplaceAccountId) {
    return NextResponse.json({ error: "Informe marketplaceAccountId" }, { status: 400 });
  }

  try {
    await deleteAdsAccountGoal(marketplaceAccountId);
    return new NextResponse(null, { status: 204 });
  } catch (err: unknown) {
    const status = (err as { status?: number }).status ?? 500;
    return NextResponse.json({ error: "Erro ao remover meta da conta" }, { status });
  }
}
