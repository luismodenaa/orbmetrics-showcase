import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import { randomUUID } from "node:crypto";
import { isPositioningFeatureEnabled } from "@/lib/positioning-feature";
import {
  hasAllowedMutationOrigin,
  requireAuthCookie,
  USER_TOKEN_COOKIE,
} from "@/lib/auth-route-security";

export async function POST(request: NextRequest) {
  if (!isPositioningFeatureEnabled()) {
    return NextResponse.json({ message: "Not Found" }, { status: 404 });
  }

  if (!hasAllowedMutationOrigin(request)) {
    return NextResponse.json({ error: "Origem inválida" }, { status: 403 });
  }

  const auth = requireAuthCookie(request, USER_TOKEN_COOKIE);
  if ("response" in auth) {
    return auth.response;
  }

  const requestId = randomUUID();
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ message: "Body inválido" }, { status: 400 });
  }

  try {
    const { data } = await axios.post(
      `${process.env.BACKEND_URL}/dashboard/ads/positioning`,
      body,
      {
        headers: { Authorization: `Bearer ${auth.token}` },
        signal: request.signal,
      },
    );
    return NextResponse.json(data);
  } catch (err: unknown) {
    if (axios.isCancel(err)) {
      return NextResponse.json(
        { message: "Não foi possível iniciar a análise agora." },
        { status: 499 },
      );
    }
    if (axios.isAxiosError(err) && err.response) {
      console.error("[api/ads/positioning] upstream error", {
        requestId,
        status: err.response.status,
        data: err.response.data,
      });
      return NextResponse.json(err.response.data, {
        status: err.response.status,
      });
    }

    console.error("[api/ads/positioning] proxy error", {
      requestId,
      err,
    });
    return NextResponse.json(
      { message: "Não foi possível iniciar a análise agora." },
      { status: 502 },
    );
  }
}
