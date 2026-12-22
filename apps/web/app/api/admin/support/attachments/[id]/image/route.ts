import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import { requireAuthCookie, ADMIN_TOKEN_COOKIE } from "@/lib/auth-route-security";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = requireAuthCookie(request, ADMIN_TOKEN_COOKIE);
  if ("response" in auth) return auth.response;

  const { id } = await params;

  try {
    const { data } = await axios.get(
      `${process.env.BACKEND_URL}/admin/support/attachments/${id}/download-url`,
      { headers: { Authorization: `Bearer ${auth.token}` } },
    );

    const imageRes = await fetch(data.url as string);
    if (!imageRes.ok) {
      return NextResponse.json({ error: "Imagem não encontrada" }, { status: 404 });
    }

    const contentType = imageRes.headers.get("content-type") ?? "image/jpeg";
    const buffer = await imageRes.arrayBuffer();

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "private, max-age=300",
      },
    });
  } catch {
    return NextResponse.json({ error: "Erro ao carregar imagem" }, { status: 500 });
  }
}
