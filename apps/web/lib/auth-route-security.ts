import { createHmac, timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
export {
  appendNextToLoginPath,
  getSafePostLoginRedirectPath,
  getSafeRelativeRedirectPath,
} from "./redirect-path";

export const USER_TOKEN_COOKIE = "orbmetrics_token";
export const ADMIN_TOKEN_COOKIE = "orbmetrics_admin_token";

type JwtPayload = Record<string, unknown> & {
  act?: { sub?: string };
  aud?: string | string[];
  exp?: number;
  iss?: string;
  nbf?: number;
  purpose?: string;
  role?: string;
  sid?: string;
};

type AuthSuccess = {
  token: string;
};

type VerifiedJwt = AuthSuccess & {
  payload: JwtPayload;
};

export function hasAllowedMutationOrigin(request: NextRequest): boolean {
  const allowedOrigins = new Set(
    [request.nextUrl.origin, process.env.FRONTEND_URL]
      .map((value) => value?.trim())
      .filter((value): value is string => Boolean(value)),
  );

  const origin = request.headers.get("origin");
  if (origin) {
    return allowedOrigins.has(origin);
  }

  const referer = request.headers.get("referer");
  if (!referer) {
    return false;
  }

  try {
    return allowedOrigins.has(new URL(referer).origin);
  } catch {
    return false;
  }
}

export function clearCookie(
  response: NextResponse,
  name: string,
  options: { httpOnly?: boolean } = {},
) {
  response.cookies.set(name, "", {
    httpOnly: options.httpOnly ?? true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 0,
    path: "/",
  });
}

export function requireAuthCookie(
  request: NextRequest,
  cookieName: string,
): { response: NextResponse } | AuthSuccess {
  const token = request.cookies.get(cookieName)?.value?.trim();
  if (!token) {
    return {
      response: NextResponse.json({ error: "Não autenticado" }, { status: 401 }),
    };
  }

  return { token };
}

export function requireVerifiedJwt(
  request: NextRequest,
  cookieName: string,
): { response: NextResponse } | VerifiedJwt {
  const auth = requireAuthCookie(request, cookieName);
  if ("response" in auth) {
    return auth;
  }

  try {
    const payload = verifyJwtHs256(auth.token);
    const expectedAdmin = cookieName === ADMIN_TOKEN_COOKIE;
    const expectedAudience = expectedAdmin
      ? "orbmetrics-admin"
      : "orbmetrics-web";
    const hasExpectedPurpose = expectedAdmin
      ? payload.purpose === "admin_access"
      : payload.purpose === "user_access" ||
        payload.purpose === "support_access";
    const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    if (
      payload.iss !== "orbmetrics-api" ||
      !audiences.includes(expectedAudience) ||
      !hasExpectedPurpose ||
      (payload.purpose === "user_access" && typeof payload.sid !== "string") ||
      (payload.purpose === "support_access" &&
        typeof payload.act?.sub !== "string")
    ) {
      throw new Error("Invalid JWT scope");
    }
    return {
      token: auth.token,
      payload,
    };
  } catch {
    return {
      response: NextResponse.json({ error: "Não autenticado" }, { status: 401 }),
    };
  }
}

export function requireVerifiedAdminJwt(
  request: NextRequest,
): { response: NextResponse } | VerifiedJwt {
  const auth = requireVerifiedJwt(request, ADMIN_TOKEN_COOKIE);
  if ("response" in auth) {
    return auth;
  }

  if (auth.payload.role !== "ADMIN") {
    return {
      response: NextResponse.json({ error: "Acesso negado" }, { status: 403 }),
    };
  }

  return auth;
}

function verifyJwtHs256(token: string): JwtPayload {
  const parts = token.split(".");
  if (parts.length !== 3) {
    throw new Error("Malformed token");
  }

  const [encodedHeader, encodedPayload, encodedSignature] = parts;
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error("Missing JWT secret");
  }

  const header = parseJwtSegment(encodedHeader);
  const payload = parseJwtSegment(encodedPayload);

  if (header.alg !== "HS256") {
    throw new Error("Unsupported JWT alg");
  }

  const expectedSignature = createHmac("sha256", secret)
    .update(`${encodedHeader}.${encodedPayload}`)
    .digest("base64url");

  const receivedBuffer = Buffer.from(encodedSignature);
  const expectedBuffer = Buffer.from(expectedSignature);
  if (
    receivedBuffer.length !== expectedBuffer.length ||
    !timingSafeEqual(receivedBuffer, expectedBuffer)
  ) {
    throw new Error("Invalid JWT signature");
  }

  const now = Math.floor(Date.now() / 1000);
  if (typeof payload.nbf === "number" && payload.nbf > now) {
    throw new Error("JWT not yet valid");
  }
  if (typeof payload.exp !== "number" || payload.exp <= now) {
    throw new Error("JWT expired");
  }

  return payload;
}

function parseJwtSegment(segment: string): Record<string, unknown> {
  const decoded = Buffer.from(segment, "base64url").toString("utf-8");
  const parsed = JSON.parse(decoded) as Record<string, unknown>;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Invalid JWT payload");
  }
  return parsed;
}
