import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import { requireAuthCookie, USER_TOKEN_COOKIE } from "@/lib/auth-route-security";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(request: NextRequest) {
  const auth = requireAuthCookie(request, USER_TOKEN_COOKIE);
  if ("response" in auth) return auth.response;
  try {
    const { data } = await axios.get(`${process.env.BACKEND_URL}/mcp-connections/overview`, {
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    return NextResponse.json(data, { headers: NO_STORE });
  } catch (err: unknown) {
    if (axios.isAxiosError(err) && err.response) {
      return NextResponse.json(err.response.data, { status: err.response.status, headers: NO_STORE });
    }
    return NextResponse.json({ message: "Erro interno" }, { status: 500, headers: NO_STORE });
  }
}
