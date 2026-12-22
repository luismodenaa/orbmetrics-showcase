import { Inject, Injectable, UnauthorizedException } from "@nestjs/common";
import { PassportStrategy } from "@nestjs/passport";
import { ExtractJwt, Strategy } from "passport-jwt";
import { SystemRole } from "@prisma/client";
import { UsersService } from "../users/users.service";
import { MemberRepository } from "@orbmetrics/core";
import { RoleRepository } from "@orbmetrics/core";
import type { RolePermissions } from "../common/permissions.types";
import {
  AUTH_REPOSITORY,
  type IAuthRepository,
} from "./interfaces/i-auth.repository";

export type JwtPayload = {
  sub: string;
  sid?: string;
  purpose: "user_access" | "admin_access" | "support_access";
  email: string;
  timezone: string;
  role: SystemRole; // campo no JWT permanece "role" para não invalidar tokens existentes
  act?: {
    sub?: string;
    email?: string;
  };
};

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private readonly usersService: UsersService,
    private readonly memberRepository: MemberRepository,
    private readonly roleRepository: RoleRepository,
    @Inject(AUTH_REPOSITORY)
    private readonly authRepository: IAuthRepository,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: process.env.JWT_SECRET as string,
      issuer: "orbmetrics-api",
      audience: ["orbmetrics-web", "orbmetrics-admin"],
      algorithms: ["HS256"],
    });
  }

  async validate(payload: JwtPayload) {
    const user = await this.usersService.findById(payload.sub);
    if (!user) {
      throw new UnauthorizedException("Usuário não encontrado");
    }
    const isAdminAccess = payload.purpose === "admin_access";
    const isUserAccess = payload.purpose === "user_access";
    const isSupportAccess = payload.purpose === "support_access";
    if (
      (!isAdminAccess && !isUserAccess && !isSupportAccess) ||
      (isAdminAccess && user.role !== SystemRole.ADMIN) ||
      (isUserAccess && (user.role === SystemRole.ADMIN || !payload.sid)) ||
      (isSupportAccess &&
        (user.role === SystemRole.ADMIN || typeof payload.act?.sub !== "string"))
    ) {
      throw new UnauthorizedException("Token inválido para este acesso");
    }
    if (
      isUserAccess &&
      !(await this.authRepository.isSessionActive(
        payload.sid as string,
        user.id,
        new Date(),
      ))
    ) {
      throw new UnauthorizedException("Sessão revogada ou expirada");
    }
    if (isSupportAccess) {
      const actor = await this.usersService.findById(payload.act?.sub as string);
      if (!actor || actor.role !== SystemRole.ADMIN) {
        throw new UnauthorizedException("Acesso de suporte inválido");
      }
    }

    // Busca sem filtro de status — detecta qualquer vínculo de membro
    const member = await this.memberRepository.findByUserId(user.id);

    if (member) {
      // Membro inativo ou removido → acesso bloqueado
      if (!member.isActive || member.deletedAt) {
        throw new UnauthorizedException("Acesso bloqueado");
      }

      const role = await this.roleRepository.findById(member.roleId);
      if (!role) {
        throw new UnauthorizedException("Função não encontrada");
      }

      const owner = await this.usersService.findById(member.ownerId);

      return {
        id: user.id,
        email: user.email,
        timezone: user.timezone,
        systemRole: user.role, // preservado para AdminGuard
        isMember: true,
        ownerId: member.ownerId,
        ownerName: owner?.name ?? null,
        permissions: role.permissions as RolePermissions,
        authPurpose: payload.purpose,
        actorUserId: isSupportAccess ? payload.act?.sub : null,
      };
    }

    return {
      id: user.id,
      email: user.email,
      timezone: user.timezone,
      systemRole: user.role, // preservado para AdminGuard
      isMember: false,
      ownerId: null,
      ownerName: null,
      permissions: null,
      authPurpose: payload.purpose,
      actorUserId: isSupportAccess ? payload.act?.sub : null,
    };
  }
}
