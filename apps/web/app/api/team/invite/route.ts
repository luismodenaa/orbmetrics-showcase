import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import { requireAuthCookie, USER_TOKEN_COOKIE } from "@/lib/auth-route-security";

// POST /api/team/invite → POST /team/invite (send invite; owner only)
export async function POST(request: NextRequest) {
  const auth = requireAuthCookie(request, USER_TOKEN_COOKIE);
  if ("response" in auth) {
    return auth.response;
  }
  const body = await request.json();

  try {
    await axios.post(`${process.env.BACKEND_URL}/team/invite`, body, {
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    return new NextResponse(null, { status: 204 });
  } catch (err: unknown) {
    if (axios.isAxiosError(err) && err.response) {
      return NextResponse.json(err.response.data, {
        status: err.response.status,
      });
    }
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}
