import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import { requireAuthCookie, USER_TOKEN_COOKIE } from "@/lib/auth-route-security";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = requireAuthCookie(request, USER_TOKEN_COOKIE);
  if ("response" in auth) {
    return auth.response;
  }

  const { id } = await params;
  const qs = request.nextUrl.searchParams.toString();
  const url = `${process.env.BACKEND_URL}/promotions/${id}/participate${qs ? `?${qs}` : ""}`;
  const body = await request.json();

  try {
    const { data, status } = await axios.post(url, body, {
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    return NextResponse.json(data, { status });
  } catch (err: unknown) {
    if (axios.isAxiosError(err) && err.response) {
      return NextResponse.json(err.response.data, { status: err.response.status });
    }
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}
