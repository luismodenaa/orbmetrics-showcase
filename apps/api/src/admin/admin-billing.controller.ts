import { Body, Controller, Get, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { BillingService } from "@orbmetrics/core";
import { AdminGuard } from "./admin.guard";
import {
  CreateAffiliateCodeDto,
  UpdateAffiliateCodeDto,
} from "./dto/admin-affiliate-code.dto";

@Controller("admin/affiliates")
@UseGuards(AuthGuard("jwt"), AdminGuard)
export class AdminBillingController {
  constructor(private readonly billingService: BillingService) {}

  @Get()
  list() {
    return this.billingService.listAffiliateCodes();
  }

  @Post()
  create(@Body() dto: CreateAffiliateCodeDto) {
    return this.billingService.createAffiliateCode(dto);
  }

  @Patch(":id")
  update(@Param("id") id: string, @Body() dto: UpdateAffiliateCodeDto) {
    return this.billingService.updateAffiliateCode(id, dto);
  }
}
