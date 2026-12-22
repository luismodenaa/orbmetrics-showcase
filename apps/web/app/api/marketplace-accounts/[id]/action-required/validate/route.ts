import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import {
  requireAuthCookie,
  USER_TOKEN_COOKIE,
} from "@/lib/auth-route-security";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = requireAuthCookie(request, USER_TOKEN_COOKIE);
  if ("response" in auth) {
    return auth.response;
  }

  const { id } = await context.params;

  try {
    const { data } = await axios.post(
      `${process.env.BACKEND_URL}/marketplace-accounts/${encodeURIComponent(id)}/action-required/validate`,
      undefined,
      { headers: { Authorization: `Bearer ${auth.token}` } },
    );
    return NextResponse.json(data);
  } catch (error: unknown) {
    if (axios.isAxiosError(error) && error.response) {
      return NextResponse.json(error.response.data, {
        status: error.response.status,
      });
    }
    return NextResponse.json({ message: "Erro interno" }, { status: 500 });
  }
}
