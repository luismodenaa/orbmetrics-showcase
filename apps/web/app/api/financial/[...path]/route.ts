import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import { requireAuthCookie, USER_TOKEN_COOKIE } from "@/lib/auth-route-security";

type Ctx = { params: Promise<{ path: string[] }> };

async function proxy(request: NextRequest, ctx: Ctx, method: string) {
  const auth = requireAuthCookie(request, USER_TOKEN_COOKIE);
  if ("response" in auth) return auth.response;

  const { path } = await ctx.params;
  const qs = request.nextUrl.searchParams.toString();
  const url = `${process.env.BACKEND_URL}/financial/${path.join("/")}${qs ? `?${qs}` : ""}`;
  const hasBody = method !== "GET" && method !== "DELETE";
  const body = hasBody ? await request.json().catch(() => undefined) : undefined;

  try {
    const { data } = await axios.request({
      url,
      method,
      data: body,
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    return NextResponse.json(data);
  } catch (err: unknown) {
    if (axios.isAxiosError(err) && err.response) {
      return NextResponse.json(err.response.data, { status: err.response.status });
    }
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

export function GET(request: NextRequest, ctx: Ctx) {
  return proxy(request, ctx, "GET");
}

export function POST(request: NextRequest, ctx: Ctx) {
  return proxy(request, ctx, "POST");
}

export function PATCH(request: NextRequest, ctx: Ctx) {
  return proxy(request, ctx, "PATCH");
}

export function DELETE(request: NextRequest, ctx: Ctx) {
  return proxy(request, ctx, "DELETE");
}
