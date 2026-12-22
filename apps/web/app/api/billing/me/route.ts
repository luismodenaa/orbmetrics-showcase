import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import { requireAuthCookie, USER_TOKEN_COOKIE } from "@/lib/auth-route-security";

export async function GET(request: NextRequest) {
  const auth = requireAuthCookie(request, USER_TOKEN_COOKIE);
  if ("response" in auth) return auth.response;
  try {
    const { data } = await axios.get(`${process.env.BACKEND_URL}/billing/me`, {
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    return NextResponse.json(data);
  } catch (error: unknown) {
    if (axios.isAxiosError(error) && error.response) {
      return NextResponse.json(error.response.data, { status: error.response.status });
    }
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}
