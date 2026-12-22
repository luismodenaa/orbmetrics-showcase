import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { SystemRole } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { UsersService } from "../users/users.service";

export const SUPPORT_ACCESS_TTL_SECONDS = 10 * 60;

export type AdminSupportAccessResult = {
  accessToken: string;
  accessTokenMaxAgeSeconds: number;
};

@Injectable()
export class AdminSupportAccessService {
  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
  ) {}

  async create(
    adminUserId: string,
    targetUserId: string,
  ): Promise<AdminSupportAccessResult> {
    const [admin, targetUser] = await Promise.all([
      this.usersService.findById(adminUserId),
      this.usersService.findById(targetUserId),
    ]);

    if (!admin || admin.role !== SystemRole.ADMIN) {
      throw new ForbiddenException("Acesso restrito a administradores");
    }
    if (!targetUser) {
      throw new NotFoundException("Usuário não encontrado");
    }
    if (targetUser.role === SystemRole.ADMIN) {
      throw new ForbiddenException(
        "Não é permitido acessar outra conta administrativa",
      );
    }

    return {
      accessToken: this.jwtService.sign(
        {
          sub: targetUser.id,
          purpose: "support_access",
          email: targetUser.email,
          timezone: targetUser.timezone,
          role: targetUser.role,
          act: {
            sub: admin.id,
            email: admin.email,
          },
        },
        {
          expiresIn: SUPPORT_ACCESS_TTL_SECONDS,
          issuer: "orbmetrics-api",
          audience: "orbmetrics-web",
          jwtid: randomUUID(),
        },
      ),
      accessTokenMaxAgeSeconds: SUPPORT_ACCESS_TTL_SECONDS,
    };
  }
}
