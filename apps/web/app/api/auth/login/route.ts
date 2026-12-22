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
      `${process.env.BACKEND_URL}/auth/email/start`,
      body,
      { timeout: 8_000 },
    );
    return NextResponse.json({
      challengeRequired: true,
      flow: data.flow,
      attemptToken: data.attemptToken,
    });
  } catch (error: unknown) {
    if (axios.isAxiosError(error) && error.response) {
      return NextResponse.json(error.response.data, {
        status: error.response.status,
      });
    }
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}
