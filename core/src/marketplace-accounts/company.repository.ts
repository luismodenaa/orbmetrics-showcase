import { Injectable } from "@nestjs/common";
import type { Company } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import type {
  CompanyWithAccounts,
  ICompanyRepository,
} from "./interfaces/i-company.repository";

@Injectable()
export class CompanyRepository implements ICompanyRepository {
  constructor(private readonly prisma: PrismaService) {}

  findAllByUserId(userId: string): Promise<CompanyWithAccounts[]> {
    return this.prisma.company.findMany({
      where: { userId },
      orderBy: [{ createdAt: "asc" }, { name: "asc" }],
      include: {
        marketplaceAccounts: {
          select: {
            id: true,
            companyId: true,
            marketplace: true,
            externalId: true,
            sellerName: true,
            isActive: true,
          },
          orderBy: [{ marketplace: "asc" }, { createdAt: "asc" }],
        },
      },
    });
  }

  findByIdForUser(userId: string, companyId: string): Promise<Company | null> {
    return this.prisma.company.findFirst({ where: { id: companyId, userId } });
  }

  findFirstByUserId(userId: string): Promise<Company | null> {
    return this.prisma.company.findFirst({
      where: { userId },
      orderBy: { createdAt: "asc" },
    });
  }

  findByNormalizedName(userId: string, normalizedName: string): Promise<Company | null> {
    return this.prisma.company.findUnique({
      where: { userId_normalizedName: { userId, normalizedName } },
    });
  }

  create(userId: string, name: string, normalizedName: string): Promise<Company> {
    return this.prisma.company.create({ data: { userId, name, normalizedName } });
  }

  updateName(id: string, name: string, normalizedName: string): Promise<Company> {
    return this.prisma.company.update({
      where: { id },
      data: { name, normalizedName },
    });
  }

  countAccounts(companyId: string): Promise<number> {
    return this.prisma.marketplaceAccount.count({ where: { companyId } });
  }

  async assignAccount(
    userId: string,
    accountId: string,
    companyId: string,
  ): Promise<boolean> {
    const result = await this.prisma.marketplaceAccount.updateMany({
      where: { id: accountId, userId },
      data: { companyId },
    });
    return result.count === 1;
  }

  async delete(id: string): Promise<void> {
    await this.prisma.company.delete({ where: { id } });
  }
}
