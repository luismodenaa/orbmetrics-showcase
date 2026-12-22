import { NextRequest } from "next/server";
import { requireVerifiedJwt, USER_TOKEN_COOKIE } from "@/lib/auth-route-security";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = requireVerifiedJwt(request, USER_TOKEN_COOKIE);
  if ("response" in auth) {
    return new Response("Unauthorized", { status: auth.response.status });
  }

  const backendUrl = new URL(`${process.env.BACKEND_URL}/notifications/stream`);
  request.nextUrl.searchParams.forEach((value, key) => {
    backendUrl.searchParams.append(key, value);
  });

  const upstream = await fetch(
    backendUrl,
    {
      headers: {
        Authorization: `Bearer ${auth.token}`,
        "user-agent": request.headers.get("user-agent") ?? "",
        "x-forwarded-for":
          request.headers.get("x-forwarded-for") ??
          request.headers.get("x-real-ip") ??
          "",
      },
    },
  );

  return new Response(upstream.body, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
