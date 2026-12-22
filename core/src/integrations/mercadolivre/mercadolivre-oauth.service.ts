import { Injectable, BadGatewayException } from "@nestjs/common";
import axios from "axios";
import { OAuthTokens } from "../base/marketplace.types";
import { MercadoLivreTransportService } from "./mercadolivre-transport.service";

const ML_AUTH_URL = "https://api.mercadolibre.com/oauth/token";

@Injectable()
export class MercadoLivreOAuthService {
  constructor(private readonly mlTransport: MercadoLivreTransportService) {}

  getAuthorizationUrl(state: string, codeChallenge: string): string {
    const clientId = process.env.ML_CLIENT_ID ?? "";
    const redirectUri = process.env.ML_REDIRECT_URI ?? "";

    const params = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: redirectUri,
      state,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
      scope: "offline_access read write",
    });

    return `https://auth.mercadolivre.com.br/authorization?${params.toString()}`;
  }

  async exchangeCodeForTokens(
    code: string,
    codeVerifier: string,
    marketplaceAccountId?: string,
  ): Promise<OAuthTokens> {
    const clientId = process.env.ML_CLIENT_ID ?? "";
    const clientSecret = process.env.ML_CLIENT_SECRET ?? "";
    const redirectUri = process.env.ML_REDIRECT_URI ?? "";

    try {
      const response = await this.mlTransport.post<{
        access_token: string;
        refresh_token: string;
        expires_in: number;
        user_id: number;
      }>(
        ML_AUTH_URL,
        new URLSearchParams({
          grant_type: "authorization_code",
          client_id: clientId,
          client_secret: clientSecret,
          code,
          redirect_uri: redirectUri,
          code_verifier: codeVerifier,
        }),
        { headers: { "Content-Type": "application/x-www-form-urlencoded" } },
        {
          requestName: "oauth_exchange_code",
          marketplaceAccountId,
        },
      );

      return {
        accessToken: response.data.access_token,
        refreshToken: response.data.refresh_token,
        expiresIn: response.data.expires_in,
        externalUserId: String(response.data.user_id),
      };
    } catch (err: unknown) {
      const message =
        axios.isAxiosError(err) && err.response?.data?.message
          ? (err.response.data.message as string)
          : "Falha ao trocar código por tokens do Mercado Livre";
      throw new BadGatewayException(message);
    }
  }

  async refreshAccessToken(
    refreshToken: string,
    marketplaceAccountId?: string,
  ): Promise<OAuthTokens> {
    const clientId = process.env.ML_CLIENT_ID ?? "";
    const clientSecret = process.env.ML_CLIENT_SECRET ?? "";

    try {
      const response = await this.mlTransport.post<{
        access_token: string;
        refresh_token: string;
        expires_in: number;
        user_id: number;
      }>(
        ML_AUTH_URL,
        new URLSearchParams({
          grant_type: "refresh_token",
          client_id: clientId,
          client_secret: clientSecret,
          refresh_token: refreshToken,
        }),
        { headers: { "Content-Type": "application/x-www-form-urlencoded" } },
        {
          requestName: "oauth_refresh_token",
          marketplaceAccountId,
        },
      );

      return {
        accessToken: response.data.access_token,
        refreshToken: response.data.refresh_token,
        expiresIn: response.data.expires_in,
        externalUserId: String(response.data.user_id),
      };
    } catch (err: unknown) {
      if (axios.isAxiosError(err)) {
        throw err;
      }

      const message =
        axios.isAxiosError(err) && err.response?.data?.message
          ? (err.response.data.message as string)
          : "Falha ao renovar token do Mercado Livre";
      throw new BadGatewayException(message);
    }
  }
}
