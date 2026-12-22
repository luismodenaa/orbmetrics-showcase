import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import { requireAuthCookie, USER_TOKEN_COOKIE } from "@/lib/auth-route-security";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  return mutate(request, params, "PATCH");
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  return mutate(request, params, "DELETE");
}

async function mutate(
  request: NextRequest,
  params: Promise<{ id: string }>,
  method: "PATCH" | "DELETE",
) {
  const auth = requireAuthCookie(request, USER_TOKEN_COOKIE);
  if ("response" in auth) return auth.response;
  const { id } = await params;

  try {
    const body = method === "PATCH" ? await request.json() : undefined;
    const response = await axios.request({
      method,
      url: `${process.env.BACKEND_URL}/companies/${encodeURIComponent(id)}`,
      data: body,
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    return method === "DELETE"
      ? new NextResponse(null, { status: 204 })
      : NextResponse.json(response.data);
  } catch (error: unknown) {
    if (axios.isAxiosError(error) && error.response) {
      return NextResponse.json(error.response.data, { status: error.response.status });
    }
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}
