import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import {
  requireAuthCookie,
  USER_TOKEN_COOKIE,
  hasAllowedMutationOrigin,
} from "@/lib/auth-route-security";

export async function GET(request: NextRequest) {
  return proxy(request, false);
}
export async function POST(request: NextRequest) {
  if (!hasAllowedMutationOrigin(request))
    return NextResponse.json({ error: "Origem inválida" }, { status: 403 });
  return proxy(request, true);
}
async function proxy(request: NextRequest, acknowledge: boolean) {
  const auth = requireAuthCookie(request, USER_TOKEN_COOKIE);
  if ("response" in auth) return auth.response;
  try {
    const { data } = await axios.request({
      url: `${process.env.BACKEND_URL}/auth/meta-conversions${acknowledge ? "/acknowledge" : ""}`,
      method: acknowledge ? "POST" : "GET",
      headers: { Authorization: `Bearer ${auth.token}` },
      timeout: 8_000,
      ...(acknowledge ? { data: await request.json() } : {}),
    });
    return NextResponse.json(data ?? {}, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return NextResponse.json(
      { error: "Conversões indisponíveis" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
