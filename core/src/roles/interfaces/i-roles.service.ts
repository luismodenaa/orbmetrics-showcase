import type { Role } from "@prisma/client";
import type { RolePermissions } from "../permissions.types";

export interface IRolesService {
  create(
    ownerId: string,
    data: { name: string; permissions: RolePermissions },
  ): Promise<Role>;

  findById(id: string): Promise<Role | null>;

  findAllByOwnerId(ownerId: string): Promise<Role[]>;

  update(
    id: string,
    ownerId: string,
    data: { name?: string; permissions?: RolePermissions },
  ): Promise<Role>;

  delete(id: string, ownerId: string): Promise<void>;
}
