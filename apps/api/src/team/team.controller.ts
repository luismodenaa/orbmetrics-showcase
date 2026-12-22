import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Request,
  UseGuards,
  HttpCode,
  Req,
} from "@nestjs/common";
import type { Request as ExpressRequest } from "express";
import { JwtAuthGuard } from "../auth/auth.guard";
import { OwnerGuard } from "../common/owner.guard";
import {
  TeamService,
  RolesService,
  InviteMemberDto,
  CreateRoleDto,
  UpdateRoleDto,
} from "@orbmetrics/core";
import { AcceptInviteDto } from "./dto/accept-invite.dto";
import { ValidateInviteDto } from "./dto/validate-invite.dto";
import { SetMemberActiveDto } from "./dto/set-member-active.dto";
import { PosthogService } from "../posthog/posthog.service";
import { POSTHOG_API_EVENTS } from "../posthog/posthog-events";
import { TeamInviteService } from "./team-invite.service";

@Controller("team")
export class TeamController {
  constructor(
    private readonly teamService: TeamService,
    private readonly rolesService: RolesService,
    private readonly posthogService: PosthogService,
    private readonly teamInviteService: TeamInviteService,
  ) {}

  // ─── Invite (rotas públicas) ───────────────────────────────────────────────

  /**
   * POST /team/invite/validate
   * Pública — valida token e retorna dados do convite para o formulário de aceite.
   */
  @Post("invite/validate")
  async validateInvite(@Body() dto: ValidateInviteDto) {
    return this.teamInviteService.validate(dto.token);
  }

  /**
   * POST /team/invite/accept
   * Pública — aceita o link de convite de uso único e cria a sessão.
   */
  @Post("invite/accept")
  async acceptInvite(
    @Body() dto: AcceptInviteDto,
    @Req() request: ExpressRequest,
  ) {
    return this.teamInviteService.accept(dto, {
      ip: request.ip || request.socket.remoteAddress || "unknown",
      userAgent: request.get("user-agent") ?? "",
    });
  }

  // ─── Members ──────────────────────────────────────────────────────────────

  /**
   * GET /team/members
   * Dono — lista membros + convites pendentes.
   */
  @Get("members")
  @UseGuards(JwtAuthGuard, OwnerGuard)
  async getMembers(@Request() req: any) {
    const ownerId: string = req.user.id;
    const [members, invites] = await Promise.all([
      this.teamService.findAllMembers(ownerId),
      this.teamService.findAllInvites(ownerId),
    ]);
    return { members, invites };
  }

  /**
   * PATCH /team/members/:id/active
   * Dono — ativa/inativa membro.
   */
  @Patch("members/:id/active")
  @UseGuards(JwtAuthGuard, OwnerGuard)
  setMemberActive(
    @Request() req: any,
    @Param("id") id: string,
    @Body() dto: SetMemberActiveDto,
  ) {
    return this.teamService.setMemberActive(id, req.user.id, dto.isActive);
  }

  /**
   * DELETE /team/members/:id
   * Dono — soft delete de membro.
   */
  @Delete("members/:id")
  @UseGuards(JwtAuthGuard, OwnerGuard)
  @HttpCode(204)
  async removeMember(@Request() req: any, @Param("id") id: string) {
    await this.teamService.removeMember(id, req.user.id);
    this.posthogService.captureForUser({
      user: req.user,
      event: POSTHOG_API_EVENTS.teamMemberRemoved,
    });
  }

  // ─── Invites ──────────────────────────────────────────────────────────────

  /**
   * POST /team/invite
   * Dono — envia convite (upsert por ownerId+email).
   */
  @Post("invite")
  @UseGuards(JwtAuthGuard, OwnerGuard)
  @HttpCode(204)
  async invite(@Request() req: any, @Body() dto: InviteMemberDto) {
    await this.teamService.invite(req.user.id, dto);

    this.posthogService.captureForUser({
      user: req.user,
      event: POSTHOG_API_EVENTS.teamMemberInvited,
      properties: { role_id: dto.roleId },
    });
  }

  /**
   * DELETE /team/invite/:id
   * Dono — cancela convite pendente.
   * DEVE vir antes de rotas estáticas como /invite/validate e /invite/accept
   * mas NestJS processa rotas estáticas antes de dinâmicas automaticamente.
   */
  @Delete("invite/:id")
  @UseGuards(JwtAuthGuard, OwnerGuard)
  @HttpCode(204)
  async cancelInvite(@Request() req: any, @Param("id") id: string) {
    await this.teamService.cancelInvite(id, req.user.id);
  }

  // ─── Roles ────────────────────────────────────────────────────────────────

  /**
   * GET /team/roles
   * Dono — lista funções.
   */
  @Get("roles")
  @UseGuards(JwtAuthGuard, OwnerGuard)
  getRoles(@Request() req: any) {
    return this.rolesService.findAllByOwnerId(req.user.id);
  }

  /**
   * POST /team/roles
   * Dono — cria função.
   */
  @Post("roles")
  @UseGuards(JwtAuthGuard, OwnerGuard)
  createRole(@Request() req: any, @Body() dto: CreateRoleDto) {
    return this.rolesService.create(req.user.id, dto);
  }

  /**
   * PATCH /team/roles/:id
   * Dono — edita função.
   */
  @Patch("roles/:id")
  @UseGuards(JwtAuthGuard, OwnerGuard)
  updateRole(
    @Request() req: any,
    @Param("id") id: string,
    @Body() dto: UpdateRoleDto,
  ) {
    return this.rolesService.update(id, req.user.id, dto);
  }

  /**
   * DELETE /team/roles/:id
   * Dono — remove função (409 se tem membros ativos).
   */
  @Delete("roles/:id")
  @UseGuards(JwtAuthGuard, OwnerGuard)
  @HttpCode(204)
  async deleteRole(@Request() req: any, @Param("id") id: string) {
    await this.rolesService.delete(id, req.user.id);
  }
}
