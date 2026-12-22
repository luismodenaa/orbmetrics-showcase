import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import { hasAllowedMutationOrigin, requireAuthCookie, USER_TOKEN_COOKIE } from "@/lib/auth-route-security";

const NO_STORE = { "Cache-Control": "no-store" };

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!hasAllowedMutationOrigin(request)) {
    return NextResponse.json({ message: "Origem não permitida" }, { status: 403 });
  }
  const auth = requireAuthCookie(request, USER_TOKEN_COOKIE);
  if ("response" in auth) return auth.response;
  const { id } = await context.params;
  try {
    await axios.delete(`${process.env.BACKEND_URL}/mcp-connections/${encodeURIComponent(id)}`, {
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    return new NextResponse(null, { status: 204, headers: NO_STORE });
  } catch (err: unknown) {
    if (axios.isAxiosError(err) && err.response) {
      return NextResponse.json(err.response.data, { status: err.response.status, headers: NO_STORE });
    }
    return NextResponse.json({ message: "Erro interno" }, { status: 500, headers: NO_STORE });
  }
}
