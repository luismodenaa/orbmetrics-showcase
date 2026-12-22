import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import {
  hasAllowedMutationOrigin,
  requireVerifiedAdminJwt,
} from "@/lib/auth-route-security";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!hasAllowedMutationOrigin(request)) {
    return NextResponse.json({ error: "Origem inválida" }, { status: 403 });
  }

  const auth = requireVerifiedAdminJwt(request);
  if ("response" in auth) return auth.response;

  const { id } = await params;
  try {
    const body = await request.json();
    const { data } = await axios.post(
      `${process.env.BACKEND_URL}/admin/support/tickets/${id}/messages`,
      body,
      { headers: { Authorization: `Bearer ${auth.token}` } },
    );
    return NextResponse.json(data);
  } catch (err: unknown) {
    if (axios.isAxiosError(err) && err.response)
      return NextResponse.json(err.response.data, { status: err.response.status });
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}
