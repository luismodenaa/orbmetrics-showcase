import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import { requireAuthCookie, USER_TOKEN_COOKIE } from "@/lib/auth-route-security";

// PATCH /api/team/members/:id/active → PATCH /team/members/:id/active
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = requireAuthCookie(request, USER_TOKEN_COOKIE);
  if ("response" in auth) {
    return auth.response;
  }
  const { id } = await params;
  const body = await request.json();

  try {
    const { data } = await axios.patch(
      `${process.env.BACKEND_URL}/team/members/${id}/active`,
      body,
      { headers: { Authorization: `Bearer ${auth.token}` } },
    );
    return NextResponse.json(data);
  } catch (err: unknown) {
    if (axios.isAxiosError(err) && err.response) {
      return NextResponse.json(err.response.data, {
        status: err.response.status,
      });
    }
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}
