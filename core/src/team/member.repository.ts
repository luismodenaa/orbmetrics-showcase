import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import type { IMemberRepository } from "./interfaces/i-member.repository";
import type { Member } from "@prisma/client";

@Injectable()
export class MemberRepository implements IMemberRepository {
  constructor(private readonly prisma: PrismaService) {}

  findByUserId(userId: string): Promise<Member | null> {
    return this.prisma.member.findUnique({ where: { userId } });
  }

  findById(id: string): Promise<Member | null> {
    return this.prisma.member.findUnique({ where: { id } });
  }

  findAllByOwnerId(ownerId: string): Promise<Member[]> {
    return this.prisma.member.findMany({
      where: { ownerId, deletedAt: null },
      include: {
        user: { select: { id: true, name: true, email: true } },
        role: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: "asc" },
    }) as unknown as Promise<Member[]>;
  }

  setActive(id: string, isActive: boolean): Promise<Member> {
    return this.prisma.member.update({ where: { id }, data: { isActive } });
  }

  softDelete(id: string): Promise<Member> {
    return this.prisma.member.update({
      where: { id },
      data: { deletedAt: new Date(), isActive: false },
    });
  }

}
