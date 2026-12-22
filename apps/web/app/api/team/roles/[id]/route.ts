import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import { requireAuthCookie, USER_TOKEN_COOKIE } from "@/lib/auth-route-security";

// PATCH  /api/team/roles/:id → PATCH  /team/roles/:id
// DELETE /api/team/roles/:id → DELETE /team/roles/:id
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
      `${process.env.BACKEND_URL}/team/roles/${id}`,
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
    await axios.delete(`${process.env.BACKEND_URL}/team/roles/${id}`, {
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
