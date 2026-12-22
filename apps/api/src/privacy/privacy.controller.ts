import { Body, Controller, Delete, Get, Post, Req, Res, UseGuards } from "@nestjs/common";
import type { Request, Response } from "express";
import type { PrivacyRequestCompletion } from "@orbmetrics/core";
import { JwtAuthGuard } from "../auth/auth.guard";
import { DeleteAccountDto } from "./dto/delete-account.dto";
import { PrivacyService } from "./privacy.service";
import { AllowExpiredSubscription } from "../auth/allow-expired-subscription.decorator";

type AuthenticatedRequest = Request & {
  user: {
    id: string;
    authPurpose: "user_access" | "admin_access" | "support_access";
  };
};

@Controller("privacy")
@UseGuards(JwtAuthGuard)
@AllowExpiredSubscription()
export class PrivacyController {
  constructor(private readonly privacyService: PrivacyService) {}

  @Get("export")
  async exportData(
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ): Promise<void> {
    const result = await this.privacyService.exportOwnData(req.user.id, {
      authPurpose: req.user.authPurpose,
      requestIp: this.extractRequestIp(req),
      userAgent: this.extractHeader(req.headers["user-agent"]),
    });

    res.setHeader("Content-Type", result.contentType);
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${result.fileName}"`,
    );
    res.setHeader("Content-Length", result.body.byteLength.toString());
    res.setHeader("X-Privacy-Receipt-Code", result.privacyRequest.receiptCode);
    res.status(200).send(result.body);
  }

  @Delete("account")
  deleteAccount(
    @Req() req: AuthenticatedRequest,
    @Body() dto: DeleteAccountDto,
  ): Promise<PrivacyRequestCompletion> {
    return this.privacyService.deleteOwnAccount(req.user.id, dto, {
      requestIp: this.extractRequestIp(req),
      userAgent: this.extractHeader(req.headers["user-agent"]),
    });
  }

  @Post("account/confirmation")
  requestAccountDeletionConfirmation(
    @Req() req: AuthenticatedRequest,
  ): Promise<void> {
    return this.privacyService.requestAccountDeletionConfirmation(req.user.id);
  }

  private extractRequestIp(req: Request): string | null {
    return req.ip || req.socket.remoteAddress || null;
  }

  private extractHeader(value: string | string[] | undefined): string | null {
    if (Array.isArray(value)) {
      return value[0]?.trim() || null;
    }

    return value?.trim() || null;
  }
}
