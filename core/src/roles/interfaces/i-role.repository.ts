import type { Role } from "@prisma/client";
import type { RolePermissions } from "../permissions.types";

export interface IRoleRepository {
  create(data: {
    ownerId: string;
    name: string;
    permissions: RolePermissions;
  }): Promise<Role>;

  findById(id: string): Promise<Role | null>;

  findAllByOwnerId(ownerId: string): Promise<Role[]>;

  update(
    id: string,
    data: { name?: string; permissions?: RolePermissions },
  ): Promise<Role>;

  countVisibleMembersByRoleId(roleId: string): Promise<number>;

  deleteRoleWithCleanup(id: string): Promise<void>;

  delete(id: string): Promise<void>;
}
