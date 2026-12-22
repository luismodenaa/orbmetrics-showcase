import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import type { IRoleRepository } from "./interfaces/i-role.repository";
import type { Role } from "@prisma/client";
import type { RolePermissions } from "./permissions.types";

@Injectable()
export class RoleRepository implements IRoleRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(data: {
    ownerId: string;
    name: string;
    permissions: RolePermissions;
  }): Promise<Role> {
    return this.prisma.role.create({ data });
  }

  findById(id: string): Promise<Role | null> {
    return this.prisma.role.findUnique({ where: { id } });
  }

  findAllByOwnerId(ownerId: string): Promise<Role[]> {
    return this.prisma.role.findMany({
      where: { ownerId },
      orderBy: { createdAt: "asc" },
      include: {
        _count: { select: { members: { where: { deletedAt: null } } } },
      },
    }) as unknown as Promise<Role[]>;
  }

  update(
    id: string,
    data: { name?: string; permissions?: RolePermissions },
  ): Promise<Role> {
    return this.prisma.role.update({ where: { id }, data });
  }

  countVisibleMembersByRoleId(roleId: string): Promise<number> {
    return this.prisma.member.count({
      where: { roleId, deletedAt: null },
    });
  }

  async deleteRoleWithCleanup(id: string): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.memberInvite.deleteMany({ where: { roleId: id } }),
      this.prisma.member.deleteMany({
        where: { roleId: id, deletedAt: { not: null } },
      }),
      this.prisma.role.delete({ where: { id } }),
    ]);
  }

  async delete(id: string): Promise<void> {
    await this.prisma.role.delete({ where: { id } });
  }
}
