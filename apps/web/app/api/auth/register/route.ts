import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import { hasAllowedMutationOrigin } from "@/lib/auth-route-security";

export async function POST(request: NextRequest) {
  if (!hasAllowedMutationOrigin(request)) {
    return NextResponse.json({ error: "Origem inválida" }, { status: 403 });
  }
  try {
    const body = await request.json();

    const { data } = await axios.post(
      `${process.env.BACKEND_URL}/auth/register`,
      body,
      { timeout: 8_000 },
    );

    return NextResponse.json(
      {
        challengeRequired: true,
        flow: data.flow,
        attemptToken: data.attemptToken,
      },
      { status: 201 },
    );
  } catch (err: unknown) {
    if (axios.isAxiosError(err) && err.response) {
      return NextResponse.json(err.response.data, {
        status: err.response.status,
      });
    }
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}
