import { NextResponse } from "next/server";

export const ACCESS_TOKEN_COOKIE = "orbmetrics_token";
export const REFRESH_TOKEN_COOKIE = "orbmetrics_refresh";
export const SESSION_BINDING_COOKIE = "orbmetrics_session_binding";
export const LAST_AUTH_METHOD_COOKIE = "orbmetrics_last_auth_method";
export const OAUTH_REGISTRATION_COOKIE = "orbmetrics_oauth_registration";
export const OAUTH_LINK_COOKIE = "orbmetrics_oauth_link";
export const OAUTH_LINK_META_COOKIE = "orbmetrics_oauth_link_meta";
export const OAUTH_NEXT_COOKIE = "orbmetrics_oauth_next";

export type AuthMethod = "email" | "google" | "apple";

export type BackendAuthResult = {
  accessToken: string;
  refreshToken: string;
  accessTokenMaxAgeSeconds: number;
  refreshTokenMaxAgeSeconds: number | null;
};

export function setUserAuthCookies(
  response: NextResponse,
  auth: BackendAuthResult,
  method: AuthMethod,
  sessionBinding: string,
): void {
  const secure = process.env.NODE_ENV === "production";
  response.cookies.set(ACCESS_TOKEN_COOKIE, auth.accessToken, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    maxAge: auth.accessTokenMaxAgeSeconds,
    path: "/",
  });
  response.cookies.set(REFRESH_TOKEN_COOKIE, auth.refreshToken, {
    httpOnly: true,
    secure,
    sameSite: "strict",
    ...(auth.refreshTokenMaxAgeSeconds === null
      ? {}
      : { maxAge: auth.refreshTokenMaxAgeSeconds }),
    path: "/",
  });
  response.cookies.set(SESSION_BINDING_COOKIE, sessionBinding, {
    httpOnly: true,
    secure,
    sameSite: "strict",
    ...(auth.refreshTokenMaxAgeSeconds === null
      ? {}
      : { maxAge: auth.refreshTokenMaxAgeSeconds }),
    path: "/",
  });
  response.cookies.set(LAST_AUTH_METHOD_COOKIE, method, {
    httpOnly: false,
    secure,
    sameSite: "lax",
    maxAge: 180 * 24 * 60 * 60,
    path: "/",
  });
}

export function clearUserAuthCookies(response: NextResponse): void {
  const secure = process.env.NODE_ENV === "production";
  for (const name of [
    ACCESS_TOKEN_COOKIE,
    REFRESH_TOKEN_COOKIE,
    SESSION_BINDING_COOKIE,
    OAUTH_REGISTRATION_COOKIE,
    OAUTH_LINK_COOKIE,
    OAUTH_LINK_META_COOKIE,
    OAUTH_NEXT_COOKIE,
  ]) {
    response.cookies.set(name, "", {
      httpOnly: true,
      secure,
      sameSite: "lax",
      maxAge: 0,
      path: "/",
    });
  }
}

export function oauthBindingCookie(provider: string): string {
  return `orbmetrics_oauth_binding_${provider.toLowerCase()}`;
}
