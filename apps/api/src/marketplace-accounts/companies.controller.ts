import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Request,
  UseGuards,
} from "@nestjs/common";
import { CompanyService } from "@orbmetrics/core";
import { JwtAuthGuard } from "../auth/auth.guard";
import { OwnerGuard } from "../common/owner.guard";
import { PermissionGuard } from "../common/permission.guard";
import { Permissions, type PermissionRequirement } from "../common/permissions.decorator";
import { CreateCompanyDto } from "./dto/create-company.dto";
import { UpdateCompanyDto } from "./dto/update-company.dto";
import {
  CompanyResponseDto,
  toCompanyResponseDto,
} from "./dto/company-response.dto";

const COMPANY_SCOPE_READ_PERMISSIONS: PermissionRequirement[] = [
  { screen: "dashboard.overview", access: "read" },
  { screen: "sales.orders", access: "read" },
  { screen: "sales.analysis", access: "read" },
  { screen: "sales.abc", access: "read" },
  { screen: "products.catalog", access: "read" },
  { screen: "management.promotions", access: "read" },
  { screen: "ads.overview", access: "read" },
  { screen: "ads.campaigns", access: "read" },
  { screen: "ads.campaignDetail", access: "read" },
  { screen: "ads.items", access: "read" },
  { screen: "ads.positioning", access: "read" },
  { screen: "financial.entries", access: "read" },
  { screen: "financial.dre", access: "read" },
];

@Controller("companies")
@UseGuards(JwtAuthGuard)
export class CompaniesController {
  constructor(private readonly companyService: CompanyService) {}

  @Get()
  @UseGuards(PermissionGuard)
  @Permissions(COMPANY_SCOPE_READ_PERMISSIONS)
  async list(
    @Request() req: { user: { id: string; ownerId?: string } },
  ): Promise<CompanyResponseDto[]> {
    const companies = await this.companyService.list(req.user.ownerId ?? req.user.id);
    return companies.map(toCompanyResponseDto);
  }

  @Post()
  @UseGuards(OwnerGuard)
  async create(
    @Request() req: { user: { id: string } },
    @Body() dto: CreateCompanyDto,
  ): Promise<CompanyResponseDto> {
    return toCompanyResponseDto(
      await this.companyService.create(req.user.id, dto.name),
    );
  }

  @Patch(":id")
  @UseGuards(OwnerGuard)
  async rename(
    @Request() req: { user: { id: string } },
    @Param("id") id: string,
    @Body() dto: UpdateCompanyDto,
  ): Promise<CompanyResponseDto> {
    return toCompanyResponseDto(
      await this.companyService.rename(req.user.id, id, dto.name),
    );
  }

  @Delete(":id")
  @HttpCode(204)
  @UseGuards(OwnerGuard)
  delete(
    @Request() req: { user: { id: string } },
    @Param("id") id: string,
  ) {
    return this.companyService.delete(req.user.id, id);
  }

  @Patch(":companyId/accounts/:accountId")
  @HttpCode(204)
  @UseGuards(OwnerGuard)
  assignAccount(
    @Request() req: { user: { id: string } },
    @Param("companyId") companyId: string,
    @Param("accountId") accountId: string,
  ) {
    return this.companyService.assignAccount(req.user.id, accountId, companyId);
  }
}
