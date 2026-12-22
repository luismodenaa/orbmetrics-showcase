import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import { requireAuthCookie, USER_TOKEN_COOKIE } from "@/lib/auth-route-security";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ requestId: string }> },
) {
  const auth = requireAuthCookie(request, USER_TOKEN_COOKIE);
  if ("response" in auth) return auth.response;

  const { requestId } = await params;
  const query = request.nextUrl.searchParams.toString();
  const url = `${process.env.BACKEND_URL}/promotions/mutations/${encodeURIComponent(requestId)}${query ? `?${query}` : ""}`;

  try {
    const { data } = await axios.get(url, {
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    return NextResponse.json(data);
  } catch (error: unknown) {
    if (axios.isAxiosError(error) && error.response) {
      return NextResponse.json(error.response.data, {
        status: error.response.status,
      });
    }
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}
