import {
  Body,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  Request,
  Res,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { AuthProvider, Marketplace } from "@prisma/client";
import type { Request as ExpressRequest, Response } from "express";
import { AuthService } from "./auth.service";
import type {
  MarketplaceConnectionOutcome,
  RequestContext,
} from "./auth.types";
import { RegisterDto } from "./dto/register.dto";
import { VerifyLoginDto } from "./dto/verify-login.dto";
import { EmailLoginDto } from "./dto/email-login.dto";
import { AdminLoginDto } from "./dto/admin-login.dto";
import { AdminVerifyDto } from "./dto/admin-verify.dto";
import { RefreshSessionDto } from "./dto/refresh-session.dto";
import { LogoutSessionDto } from "./dto/logout-session.dto";
import {
  CompleteOAuthDto,
  OAuthCallbackDto,
  OAuthPendingDto,
  StartOAuthDto,
  StartOAuthLinkDto,
  VerifyOAuthLinkDto,
} from "./dto/oauth.dto";
import { JwtAuthGuard } from "./auth.guard";
import { OwnerGuard } from "../common/owner.guard";
import { AuthNoStoreInterceptor } from "./auth-no-store.interceptor";
import { META_REGISTRATION_CONTEXT_HEADER, verifyMetaRegistrationContext, type MetaRegistrationOperation } from "@orbmetrics/core/meta-conversions/meta-registration-context";
import { MarketplaceAdsAccountDto } from "./dto/marketplace-ads.dto";

@Controller("auth")
@UseInterceptors(AuthNoStoreInterceptor)
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post("register")
  async register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Post("email/start")
  @HttpCode(200)
  async startEmailLogin(@Body() dto: EmailLoginDto) {
    return this.authService.startEmailLogin(dto);
  }

  @Post("email/verify")
  @HttpCode(200)
  async verifyEmail(
    @Body() dto: VerifyLoginDto,
    @Req() request: ExpressRequest,
  ) {
    return this.authService.verifyEmail(dto, this.registrationContext(request, "email-verify"));
  }

  @Post("admin/login")
  @HttpCode(200)
  startAdminLogin(@Body() dto: AdminLoginDto) {
    return this.authService.startAdminLogin(dto);
  }

  @Post("admin/verify")
  @HttpCode(200)
  verifyAdmin(@Body() dto: AdminVerifyDto) {
    return this.authService.verifyAdmin(dto);
  }

  @Post("session/refresh")
  @HttpCode(200)
  refreshSession(
    @Body() dto: RefreshSessionDto,
    @Req() request: ExpressRequest,
  ) {
    return this.authService.refreshSession(dto, this.requestContext(request));
  }

  @Post("session/logout")
  @HttpCode(204)
  async logout(@Body() dto: LogoutSessionDto): Promise<void> {
    await this.authService.logout(dto.refreshToken);
  }

  @Get("oauth/providers")
  getOAuthProviders() {
    return this.authService.getOAuthProviders();
  }

  @Post("oauth/:provider/start")
  @HttpCode(200)
  startOAuth(
    @Param("provider") providerParam: string,
    @Body() dto: StartOAuthDto,
  ) {
    return this.authService.startOAuth(
      this.resolveAuthProvider(providerParam),
      dto,
    );
  }

  @Post("oauth/:provider/callback")
  @HttpCode(200)
  completeOAuthCallback(
    @Param("provider") providerParam: string,
    @Body() dto: OAuthCallbackDto,
    @Req() request: ExpressRequest,
  ) {
    return this.authService.completeOAuthCallback({
      provider: this.resolveAuthProvider(providerParam),
      state: dto.state,
      code: dto.code,
      browserBinding: dto.browserBinding,
      appleUser: dto.appleUser,
      context: this.requestContext(request),
    });
  }

  @Post("oauth/registration/pending")
  @HttpCode(200)
  getOAuthRegistration(@Body() dto: OAuthPendingDto) {
    return this.authService.getOAuthRegistration(dto.registrationToken);
  }

  @Post("oauth/registration/complete")
  @HttpCode(200)
  completeOAuthRegistration(
    @Body() dto: CompleteOAuthDto,
    @Req() request: ExpressRequest,
  ) {
    return this.authService.completeOAuthRegistration(
      dto,
      this.registrationContext(request, "oauth-registration"),
    );
  }

  @Post("oauth/link/start")
  @HttpCode(200)
  startOAuthExistingAccountLink(@Body() dto: StartOAuthLinkDto) {
    return this.authService.startOAuthExistingAccountLink(dto);
  }

  @Post("oauth/link/verify")
  @HttpCode(200)
  verifyOAuthLink(
    @Body() dto: VerifyOAuthLinkDto,
    @Req() request: ExpressRequest,
  ) {
    return this.authService.verifyOAuthLink(
      dto,
      this.requestContext(request),
    );
  }

  @Get(":marketplace/url")
  @UseGuards(JwtAuthGuard, OwnerGuard)
  async getMarketplaceUrl(
    @Param("marketplace") marketplaceParam: string,
    @Request()
    req: {
      user: {
        id: string;
        authPurpose: "user_access" | "admin_access" | "support_access";
      };
    },
    @Query("companyId") companyId?: string,
  ) {
    const marketplace = this.resolveMarketplace(marketplaceParam);
    const authUrl = await this.authService.getMarketplaceAuthorizationUrl(
      req.user.id,
      marketplace,
      req.user.authPurpose,
      companyId,
    );
    return { authUrl };
  }

  @Get(":marketplace/callback")
  async marketplaceCallback(
    @Param("marketplace") marketplaceParam: string,
    @Query("code") code: string | undefined,
    @Query("state") state: string | undefined,
    @Query("shop_id") shopId: string | undefined,
    @Query("main_account_id") mainAccountId: string | undefined,
    @Query() query: Record<string, string | string[] | undefined>,
    @Res() reply: Response,
  ) {
    const marketplace = this.resolveMarketplace(marketplaceParam);
    const outcome = await this.authService.completeMarketplaceCallback(
      marketplace,
      {
        state,
        code,
        shopId,
        mainAccountId,
        providerError:
          this.firstQueryValue(query.error) ??
          this.firstQueryValue(query.error_code) ??
          this.firstQueryValue(query.error_reason),
        query,
      },
    );
    return reply.redirect(this.marketplaceCallbackUrl(outcome));
  }

  @Get(":marketplace/ads/url")
  @UseGuards(JwtAuthGuard, OwnerGuard)
  async getMarketplaceAdsUrl(
    @Param("marketplace") marketplaceParam: string,
    @Query() dto: MarketplaceAdsAccountDto,
    @Request()
    req: {
      user: {
        id: string;
        authPurpose: "user_access" | "admin_access" | "support_access";
      };
    },
  ) {
    const marketplace = this.resolveMarketplace(marketplaceParam);
    if (marketplace !== Marketplace.SHOPEE) {
      throw new NotFoundException("Conexão Ads separada disponível apenas para Shopee");
    }
    const authUrl = await this.authService.getMarketplaceAdsAuthorizationUrl(
      req.user.id,
      dto.marketplaceAccountId,
      req.user.authPurpose,
    );
    return { authUrl };
  }

  @Get(":marketplace/ads/callback")
  async marketplaceAdsCallback(
    @Param("marketplace") marketplaceParam: string,
    @Query("code") code: string | undefined,
    @Query("state") state: string | undefined,
    @Query("shop_id") shopId: string | undefined,
    @Res() reply: Response,
    @Query() query: Record<string, string | string[] | undefined> = {},
  ) {
    const marketplace = this.resolveMarketplace(marketplaceParam);
    if (marketplace !== Marketplace.SHOPEE) {
      throw new NotFoundException("Callback Ads disponível apenas para Shopee");
    }
    const outcome = await this.authService.completeMarketplaceAdsCallback({
      state,
      code,
      shopId,
      providerError:
        this.firstQueryValue(query.error) ??
        this.firstQueryValue(query.error_code) ??
        this.firstQueryValue(query.error_reason),
    });
    return reply.redirect(this.marketplaceCallbackUrl(outcome));
  }

  @Get(":marketplace/ads/connections")
  @UseGuards(JwtAuthGuard, OwnerGuard)
  getMarketplaceAdsConnections(
    @Param("marketplace") marketplaceParam: string,
    @Request()
    req: {
      user: {
        id: string;
        authPurpose: "user_access" | "admin_access" | "support_access";
      };
    },
  ) {
    const marketplace = this.resolveMarketplace(marketplaceParam);
    if (marketplace !== Marketplace.SHOPEE) {
      throw new NotFoundException(
        "Listagem Ads separada disponível apenas para Shopee",
      );
    }
    return this.authService.getMarketplaceAdsConnections(
      req.user.id,
      req.user.authPurpose,
    );
  }

  @Get(":marketplace/ads/status")
  @UseGuards(JwtAuthGuard, OwnerGuard)
  getMarketplaceAdsStatus(
    @Param("marketplace") marketplaceParam: string,
    @Query() dto: MarketplaceAdsAccountDto,
    @Request()
    req: {
      user: {
        id: string;
        authPurpose: "user_access" | "admin_access" | "support_access";
      };
    },
  ) {
    const marketplace = this.resolveMarketplace(marketplaceParam);
    if (marketplace !== Marketplace.SHOPEE) {
      throw new NotFoundException("Status Ads separado disponível apenas para Shopee");
    }
    return this.authService.getMarketplaceAdsStatus(
      req.user.id,
      dto.marketplaceAccountId,
      req.user.authPurpose,
    );
  }

  @Post(":marketplace/ads/disconnect")
  @HttpCode(204)
  @UseGuards(JwtAuthGuard, OwnerGuard)
  async disconnectMarketplaceAds(
    @Param("marketplace") marketplaceParam: string,
    @Body() dto: MarketplaceAdsAccountDto,
    @Request()
    req: {
      user: {
        id: string;
        authPurpose: "user_access" | "admin_access" | "support_access";
      };
    },
  ): Promise<void> {
    const marketplace = this.resolveMarketplace(marketplaceParam);
    if (marketplace !== Marketplace.SHOPEE) {
      throw new NotFoundException("Desconexão Ads disponível apenas para Shopee");
    }
    await this.authService.disconnectMarketplaceAds(
      req.user.id,
      dto.marketplaceAccountId,
      req.user.authPurpose,
    );
  }

  private registrationContext(request: ExpressRequest, operation: MetaRegistrationOperation): RequestContext {
    return {
      ...this.requestContext(request),
      metaRegistrationRequest: verifyMetaRegistrationContext(request.get(META_REGISTRATION_CONTEXT_HEADER), operation, request.body),
    };
  }

  private requestContext(request: ExpressRequest): RequestContext {
    return {
      ip: request.ip || request.socket.remoteAddress || "unknown",
      userAgent: request.get("user-agent") ?? "",
    };
  }

  private marketplaceCallbackUrl(
    outcome: MarketplaceConnectionOutcome,
  ): string {
    const frontendUrl = process.env.FRONTEND_URL ?? "http://localhost:3000";
    const redirect = new URL("/dashboard/marketplaces", frontendUrl);
    redirect.searchParams.set("connectionSurface", outcome.connectionSurface);
    redirect.searchParams.set("connectionResult", outcome.connectionResult);
    redirect.searchParams.set("connectionReason", outcome.connectionReason);
    redirect.searchParams.set("marketplace", outcome.marketplace);
    if (outcome.marketplaceAccountId) {
      redirect.searchParams.set(
        "marketplaceAccountId",
        outcome.marketplaceAccountId,
      );
    }
    return redirect.toString();
  }

  private firstQueryValue(
    value: string | string[] | undefined,
  ): string | undefined {
    return Array.isArray(value) ? value[0] : value;
  }

  private resolveAuthProvider(param: string): AuthProvider {
    const provider = param.toUpperCase() as AuthProvider;
    if (!Object.values(AuthProvider).includes(provider)) {
      throw new NotFoundException("Provedor de acesso não suportado");
    }
    return provider;
  }

  private resolveMarketplace(param: string): Marketplace {
    const marketplace = param.toUpperCase() as Marketplace;
    if (!Object.values(Marketplace).includes(marketplace)) {
      throw new NotFoundException(`Marketplace não suportado: ${param}`);
    }
    return marketplace;
  }
}
