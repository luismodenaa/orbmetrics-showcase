import type { Member, MemberInvite, User } from "@prisma/client";

export interface ITeamService {
  invite(ownerId: string, dto: { email: string; roleId: string }): Promise<void>;
  validateInvite(token: string): Promise<MemberInvite>;
  acceptInvite(
    token: string,
    data: { name: string; phoneNumber?: string | null },
  ): Promise<{ user: User; ownerId: string; isNewUser: boolean }>;
  cancelInvite(inviteId: string, ownerId: string): Promise<void>;
  setMemberActive(
    memberId: string,
    ownerId: string,
    isActive: boolean,
  ): Promise<Member>;
  removeMember(memberId: string, ownerId: string): Promise<void>;
  findAllMembers(ownerId: string): Promise<Member[]>;
  findAllInvites(ownerId: string): Promise<MemberInvite[]>;
}
