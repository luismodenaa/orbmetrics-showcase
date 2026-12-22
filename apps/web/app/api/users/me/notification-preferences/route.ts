import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import { requireAuthCookie, USER_TOKEN_COOKIE } from "@/lib/auth-route-security";

export async function GET(request: NextRequest) {
  const auth = requireAuthCookie(request, USER_TOKEN_COOKIE);
  if ("response" in auth) {
    return auth.response;
  }

  try {
    const { data } = await axios.get(
      `${process.env.BACKEND_URL}/users/me/notification-preferences`,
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

export async function PATCH(request: NextRequest) {
  const auth = requireAuthCookie(request, USER_TOKEN_COOKIE);
  if ("response" in auth) {
    return auth.response;
  }
  const body = await request.json();

  try {
    const { data } = await axios.patch(
      `${process.env.BACKEND_URL}/users/me/notification-preferences`,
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
