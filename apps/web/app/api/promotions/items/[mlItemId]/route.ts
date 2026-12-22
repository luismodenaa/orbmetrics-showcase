import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import { requireAuthCookie, USER_TOKEN_COOKIE } from "@/lib/auth-route-security";

function requireUserToken(request: NextRequest) {
  return requireAuthCookie(request, USER_TOKEN_COOKIE);
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ mlItemId: string }> },
) {
  const auth = requireUserToken(request);
  if ("response" in auth) {
    return auth.response;
  }
  const { mlItemId } = await params;
  const qs = request.nextUrl.searchParams.toString();
  const url = `${process.env.BACKEND_URL}/promotions/items/${mlItemId}${qs ? `?${qs}` : ""}`;
  const body = await request.json();

  try {
    const { data } = await axios.post(url, body, {
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    return NextResponse.json(data);
  } catch (err: unknown) {
    if (axios.isAxiosError(err) && err.response) {
      return NextResponse.json(err.response.data, { status: err.response.status });
    }
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ mlItemId: string }> },
) {
  const auth = requireUserToken(request);
  if ("response" in auth) {
    return auth.response;
  }
  const { mlItemId } = await params;
  const qs = request.nextUrl.searchParams.toString();
  const url = `${process.env.BACKEND_URL}/promotions/items/${mlItemId}${qs ? `?${qs}` : ""}`;
  const body = await request.json();

  try {
    const { data } = await axios.put(url, body, {
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    return NextResponse.json(data);
  } catch (err: unknown) {
    if (axios.isAxiosError(err) && err.response) {
      return NextResponse.json(err.response.data, { status: err.response.status });
    }
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ mlItemId: string }> },
) {
  const auth = requireUserToken(request);
  if ("response" in auth) {
    return auth.response;
  }
  const { mlItemId } = await params;
  const qs = request.nextUrl.searchParams.toString();
  const url = `${process.env.BACKEND_URL}/promotions/items/${mlItemId}${qs ? `?${qs}` : ""}`;

  try {
    const { data } = await axios.delete(url, {
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    return NextResponse.json(data);
  } catch (err: unknown) {
    if (axios.isAxiosError(err) && err.response) {
      return NextResponse.json(err.response.data, { status: err.response.status });
    }
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}
