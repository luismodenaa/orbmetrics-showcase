import axios from "axios";
import { NextRequest, NextResponse } from "next/server";
import {
  hasAllowedMutationOrigin,
  requireAuthCookie,
  USER_TOKEN_COOKIE,
} from "@/lib/auth-route-security";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!hasAllowedMutationOrigin(request)) {
    return NextResponse.json({ error: "Origem não permitida" }, { status: 403 });
  }

  const auth = requireAuthCookie(request, USER_TOKEN_COOKIE);
  if ("response" in auth) return auth.response;

  const { id } = await params;

  try {
    const payload = await request.json();
    const { data } = await axios.patch(
      `${process.env.BACKEND_URL}/shipping-cost-monitoring/events/${encodeURIComponent(id)}/review-status`,
      payload,
      {
        headers: { Authorization: `Bearer ${auth.token}` },
      },
    );
    return NextResponse.json(data);
  } catch (error: unknown) {
    if (axios.isAxiosError(error) && error.response) {
      return NextResponse.json(error.response.data, {
        status: error.response.status,
      });
    }
    return NextResponse.json(
      { error: "Não foi possível atualizar a revisão" },
      { status: 500 },
    );
  }
}
