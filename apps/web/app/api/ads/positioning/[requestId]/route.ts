import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import { isPositioningFeatureEnabled } from "@/lib/positioning-feature";
import { requireAuthCookie, USER_TOKEN_COOKIE } from "@/lib/auth-route-security";

type RouteContext = {
  params: Promise<{ requestId: string }>;
};

export async function GET(request: NextRequest, context: RouteContext) {
  if (!isPositioningFeatureEnabled()) {
    return NextResponse.json({ message: "Not Found" }, { status: 404 });
  }

  const auth = requireAuthCookie(request, USER_TOKEN_COOKIE);
  if ("response" in auth) {
    return auth.response;
  }

  const { requestId } = await context.params;

  try {
    const { data } = await axios.get(
      `${process.env.BACKEND_URL}/dashboard/ads/positioning/${encodeURIComponent(requestId)}`,
      {
        headers: { Authorization: `Bearer ${auth.token}` },
        signal: request.signal,
      },
    );
    return NextResponse.json(data);
  } catch (err: unknown) {
    if (axios.isCancel(err)) {
      return NextResponse.json(
        { message: "Não foi possível consultar a análise agora." },
        { status: 499 },
      );
    }
    if (axios.isAxiosError(err) && err.response) {
      return NextResponse.json(err.response.data, {
        status: err.response.status,
      });
    }
    return NextResponse.json(
      { message: "Não foi possível consultar a análise agora." },
      { status: 502 },
    );
  }
}
