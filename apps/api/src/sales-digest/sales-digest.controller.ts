import { Controller, Get, NotFoundException, Param, Request, UseGuards } from "@nestjs/common";
import { SalesDigestService } from "@orbmetrics/core";
import { JwtAuthGuard } from "../auth/auth.guard";
import { PermissionGuard } from "../common/permission.guard";
import { Permissions } from "../common/permissions.decorator";

@Controller("sales-digest")
@UseGuards(JwtAuthGuard, PermissionGuard)
export class SalesDigestController {
  constructor(private readonly salesDigestService: SalesDigestService) {}

  @Get("reports/:id")
  @Permissions({ screen: "dashboard.overview", access: "read" })
  async getReport(
    @Request() request: { user: { id: string; ownerId?: string | null } },
    @Param("id") id: string,
  ) {
    const userId = request.user.ownerId ?? request.user.id;
    const report = await this.salesDigestService.getReportForUser(userId, id);
    if (!report) throw new NotFoundException("Resumo não encontrado ou expirado");
    return report;
  }
}
