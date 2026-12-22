import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import { requireVerifiedJwt, USER_TOKEN_COOKIE } from "@/lib/auth-route-security";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = requireVerifiedJwt(request, USER_TOKEN_COOKIE);
  if ("response" in auth) return auth.response;

  const { id } = await params;
  try {
    const { data } = await axios.get(
      `${process.env.BACKEND_URL}/support/attachments/${id}/download-url`,
      { headers: { Authorization: `Bearer ${auth.token}` } },
    );
    const fileRes = await fetch(data.url as string, { cache: "no-store" });
    if (!fileRes.ok) {
      return NextResponse.json({ error: "Arquivo não encontrado" }, { status: 404 });
    }

    const contentType = fileRes.headers.get("content-type") ?? "application/octet-stream";
    const buffer = await fileRes.arrayBuffer();

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err: unknown) {
    if (axios.isAxiosError(err) && err.response)
      return NextResponse.json(err.response.data, { status: err.response.status });
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}
