import type { Member } from "@prisma/client";

export interface IMemberRepository {
  findByUserId(userId: string): Promise<Member | null>;
  findById(id: string): Promise<Member | null>;
  findAllByOwnerId(ownerId: string): Promise<Member[]>;
  setActive(id: string, isActive: boolean): Promise<Member>;
  softDelete(id: string): Promise<Member>;
}
