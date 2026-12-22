import {
  Body,
  Controller,
  Get,
  HttpCode,
  Patch,
  Post,
  Request,
  UseGuards,
} from "@nestjs/common";
import { BillingService } from "@orbmetrics/core";
import { SkipThrottle } from "@nestjs/throttler";
import { JwtAuthGuard } from "../auth/auth.guard";
import { AllowExpiredSubscription } from "../auth/allow-expired-subscription.decorator";
import { CaktoWebhookDto } from "./dto/cakto-webhook.dto";
import { CreateCheckoutDto } from "./dto/create-checkout.dto";
import { OwnerGuard } from "../common/owner.guard";
import { ChangeBillingPlanDto } from "./dto/change-billing-plan.dto";
import { ChangePaymentMethodDto } from "./dto/change-payment-method.dto";

type BillingRequest = {
  user: {
    id: string;
    timezone: string;
    isMember?: boolean;
    ownerId?: string | null;
    ownerName?: string | null;
  };
};

@Controller("billing")
export class BillingController {
  constructor(private readonly billingService: BillingService) {}

  @Get("public-offer")
  getPublicOffer() {
    return this.billingService.getPublicOffer();
  }

  @Get("me")
  @UseGuards(JwtAuthGuard)
  @AllowExpiredSubscription()
  async getMe(@Request() req: BillingRequest) {
    const overview = await this.billingService.getManagementOverview(
      req.user.ownerId ?? req.user.id,
      { includeFinancialDetails: !req.user.isMember },
    );
    return {
      ...overview,
      timezone: req.user.timezone,
      isMember: Boolean(req.user.isMember),
      ownerName: req.user.ownerName ?? null,
    };
  }

  @Post("checkout")
  @UseGuards(JwtAuthGuard, OwnerGuard)
  @AllowExpiredSubscription()
  createCheckout(@Request() req: BillingRequest, @Body() dto: CreateCheckoutDto) {
    return this.billingService.createCheckout({
      userId: req.user.id,
      plan: dto.plan,
      billingInterval: dto.billingInterval,
    });
  }

  @Patch("plan")
  @UseGuards(JwtAuthGuard, OwnerGuard)
  @AllowExpiredSubscription()
  changePlan(@Request() req: BillingRequest, @Body() dto: ChangeBillingPlanDto) {
    return this.billingService.changePlan({
      userId: req.user.id,
      plan: dto.plan,
      billingInterval: dto.billingInterval,
    });
  }

  @Patch("payment-method")
  @UseGuards(JwtAuthGuard, OwnerGuard)
  @AllowExpiredSubscription()
  changePaymentMethod(
    @Request() req: BillingRequest,
    @Body() dto: ChangePaymentMethodDto,
  ) {
    return this.billingService.changePaymentMethod({
      userId: req.user.id,
      paymentMethod: dto.paymentMethod,
    });
  }

  @Post("cancel")
  @UseGuards(JwtAuthGuard, OwnerGuard)
  @AllowExpiredSubscription()
  cancelSubscription(@Request() req: BillingRequest) {
    return this.billingService.cancelSubscription(req.user.id);
  }

  @Post("webhooks/cakto")
  @HttpCode(200)
  @SkipThrottle({ short: true, medium: true, long: true })
  receiveCaktoWebhook(@Body() dto: CaktoWebhookDto) {
    return this.billingService.processCaktoWebhook(dto);
  }
}
