import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import { requireAuthCookie, USER_TOKEN_COOKIE } from "@/lib/auth-route-security";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; accountId: string }> },
) {
  const auth = requireAuthCookie(request, USER_TOKEN_COOKIE);
  if ("response" in auth) return auth.response;
  const { id, accountId } = await params;

  try {
    await axios.patch(
      `${process.env.BACKEND_URL}/companies/${encodeURIComponent(id)}/accounts/${encodeURIComponent(accountId)}`,
      undefined,
      { headers: { Authorization: `Bearer ${auth.token}` } },
    );
    return new NextResponse(null, { status: 204 });
  } catch (error: unknown) {
    if (axios.isAxiosError(error) && error.response) {
      return NextResponse.json(error.response.data, { status: error.response.status });
    }
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}
