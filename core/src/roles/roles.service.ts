import {
  Injectable,
  NotFoundException,
  ConflictException,
  ForbiddenException,
} from "@nestjs/common";
import { RoleRepository } from "./role.repository";
import type { IRolesService } from "./interfaces/i-roles.service";
import type { Role } from "@prisma/client";
import type { RolePermissions } from "./permissions.types";

@Injectable()
export class RolesService implements IRolesService {
  constructor(
    private readonly roleRepository: RoleRepository,
  ) {}

  create(
    ownerId: string,
    data: { name: string; permissions: RolePermissions },
  ): Promise<Role> {
    return this.roleRepository.create({ ownerId, ...data });
  }

  findById(id: string): Promise<Role | null> {
    return this.roleRepository.findById(id);
  }

  findAllByOwnerId(ownerId: string): Promise<Role[]> {
    return this.roleRepository.findAllByOwnerId(ownerId);
  }

  async update(
    id: string,
    ownerId: string,
    data: { name?: string; permissions?: RolePermissions },
  ): Promise<Role> {
    const role = await this.roleRepository.findById(id);
    if (!role) throw new NotFoundException("Função não encontrada");
    if (role.ownerId !== ownerId) throw new ForbiddenException("Acesso negado");
    return this.roleRepository.update(id, data);
  }

  async delete(id: string, ownerId: string): Promise<void> {
    const role = await this.roleRepository.findById(id);
    if (!role) throw new NotFoundException("Função não encontrada");
    if (role.ownerId !== ownerId) throw new ForbiddenException("Acesso negado");

    const memberCount =
      await this.roleRepository.countVisibleMembersByRoleId(id);

    if (memberCount > 0) {
      throw new ConflictException(
        `Esta função possui ${memberCount} membro(s) vinculado(s). Reatribua ou remova esses membros antes de excluir.`,
      );
    }

    await this.roleRepository.deleteRoleWithCleanup(id);
  }
}
