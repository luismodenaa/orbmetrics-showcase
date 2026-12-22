import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import { requireAuthCookie, USER_TOKEN_COOKIE } from "@/lib/auth-route-security";

// DELETE /api/team/invite/:id → DELETE /team/invite/:id (cancel invite; owner only)
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = requireAuthCookie(_request, USER_TOKEN_COOKIE);
  if ("response" in auth) {
    return auth.response;
  }
  const { id } = await params;

  try {
    await axios.delete(`${process.env.BACKEND_URL}/team/invite/${id}`, {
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
