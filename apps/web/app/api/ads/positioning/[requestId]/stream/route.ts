import { NextRequest, NextResponse } from "next/server";
import { isPositioningFeatureEnabled } from "@/lib/positioning-feature";
import { requireAuthCookie, USER_TOKEN_COOKIE } from "@/lib/auth-route-security";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ requestId: string }>;
};

export async function GET(request: NextRequest, context: RouteContext) {
  if (!isPositioningFeatureEnabled()) {
    return NextResponse.json({ message: "Not Found" }, { status: 404 });
  }

  const auth = requireAuthCookie(request, USER_TOKEN_COOKIE);
  if ("response" in auth) {
    return new Response("Unauthorized", { status: auth.response.status });
  }

  const { requestId } = await context.params;
  const upstream = await fetch(
    `${process.env.BACKEND_URL}/dashboard/ads/positioning/${encodeURIComponent(requestId)}/stream`,
    {
      headers: {
        Authorization: `Bearer ${auth.token}`,
        "user-agent": request.headers.get("user-agent") ?? "",
        "x-forwarded-for":
          request.headers.get("x-forwarded-for") ??
          request.headers.get("x-real-ip") ??
          "",
      },
      signal: request.signal,
    },
  );

  if (!upstream.ok || !upstream.body) {
    return new Response("Não foi possível acompanhar a análise agora.", {
      status: upstream.status || 502,
    });
  }

  return new Response(upstream.body, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
