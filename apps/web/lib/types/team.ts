import type { RolePermissions } from "@/lib/permissions";

export type {
  LegacyPermissionKey,
  PermissionModule,
  PermissionModuleId,
  PermissionScreen,
  RolePermissions,
  ScreenAccess,
  ScreenPermission,
} from "@/lib/permissions";

export interface TeamRole {
  id: string;
  ownerId: string;
  name: string;
  permissions: RolePermissions;
  createdAt: string;
  _count?: { members: number };
}

export interface TeamMember {
  id: string;
  ownerId: string;
  userId: string;
  roleId: string;
  isActive: boolean;
  deletedAt: string | null;
  createdAt: string;
  user?: { id: string; name: string; email: string };
  role?: { id: string; name: string };
}

export interface MemberInvite {
  id: string;
  ownerId: string;
  email: string;
  roleId: string;
  token: string;
  expiresAt: string;
  createdAt: string;
}

export interface TeamData {
  members: TeamMember[];
  invites: MemberInvite[];
}
