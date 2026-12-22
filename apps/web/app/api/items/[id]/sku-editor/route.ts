import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import { requireAuthCookie, USER_TOKEN_COOKIE } from "@/lib/auth-route-security";

async function proxy(request: NextRequest, id: string) {
  const auth = requireAuthCookie(request, USER_TOKEN_COOKIE);
  if ("response" in auth) return auth.response;
  try {
    const { data } = await axios.request({
      method: "get",
      url: `${process.env.BACKEND_URL}/items/${id}/sku-editor`,
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    return NextResponse.json(data);
  } catch (err: unknown) {
    if (axios.isAxiosError(err) && err.response) return NextResponse.json(err.response.data, { status: err.response.status });
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return proxy(request, (await params).id);
}
