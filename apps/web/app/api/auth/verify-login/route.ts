import { metaAttributionFromRequest, metaRegistrationHeaders } from "@/lib/meta-attribution-server";
import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import { randomBytes } from "node:crypto";
import { fetchAuthenticatedUser } from "@/lib/server-auth-user";
import { hasAllowedMutationOrigin } from "@/lib/auth-route-security";
import { setUserAuthCookies } from "@/lib/auth-cookies";

export async function POST(request: NextRequest) {
  if (!hasAllowedMutationOrigin(request)) {
    return NextResponse.json({ error: "Origem inválida" }, { status: 403 });
  }
  try {
    const body = await request.json();
    const sessionBinding = randomBytes(32).toString("base64url");
    const registrationBody = { ...body, ...metaAttributionFromRequest(request), sessionBinding };
    const { data } = await axios.post(
      `${process.env.BACKEND_URL}/auth/email/verify`,
      registrationBody,
      { timeout: 8_000, headers: metaRegistrationHeaders(request, registrationBody, "email-verify") },
    );
    const user = await fetchAuthenticatedUser(data.accessToken);
    const response = NextResponse.json({
      user,
      registrationCompleted: data.registrationCompleted === true,
    });
    setUserAuthCookies(response, data, "email", sessionBinding);
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (error: unknown) {
    if (axios.isAxiosError(error) && error.response) {
      return NextResponse.json(error.response.data, {
        status: error.response.status,
      });
    }
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}
