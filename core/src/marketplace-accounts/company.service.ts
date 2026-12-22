import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { Company, Prisma } from "@prisma/client";
import { CacheService } from "../cache/cache.service";
import { CompanyRepository } from "./company.repository";
import type { CompanyWithAccounts } from "./interfaces/i-company.repository";
import type { ICompanyService } from "./interfaces/i-company.service";

const DEFAULT_COMPANY_NAME = "Empresa principal";
const MAX_COMPANY_NAME_LENGTH = 80;

@Injectable()
export class CompanyService implements ICompanyService {
  constructor(
    private readonly repository: CompanyRepository,
    private readonly cacheService: CacheService,
  ) {}

  list(userId: string): Promise<CompanyWithAccounts[]> {
    return this.repository.findAllByUserId(userId);
  }

  async create(userId: string, rawName: string): Promise<Company> {
    const { name, normalizedName } = this.normalizeName(rawName);
    await this.assertNameAvailable(userId, normalizedName);
    try {
      const company = await this.repository.create(userId, name, normalizedName);
      await this.invalidateScopeCaches(userId);
      return company;
    } catch (error) {
      this.rethrowUniqueName(error);
    }
  }

  async rename(userId: string, companyId: string, rawName: string): Promise<Company> {
    const company = await this.requireCompany(userId, companyId);
    const { name, normalizedName } = this.normalizeName(rawName);
    const duplicate = await this.repository.findByNormalizedName(userId, normalizedName);
    if (duplicate && duplicate.id !== company.id) {
      throw new ConflictException("Já existe uma empresa com este nome");
    }
    try {
      const updated = await this.repository.updateName(company.id, name, normalizedName);
      await this.invalidateScopeCaches(userId);
      return updated;
    } catch (error) {
      this.rethrowUniqueName(error);
    }
  }

  async delete(userId: string, companyId: string): Promise<void> {
    const company = await this.requireCompany(userId, companyId);
    const [accountCount, companies] = await Promise.all([
      this.repository.countAccounts(company.id),
      this.repository.findAllByUserId(userId),
    ]);
    if (accountCount > 0) {
      throw new BadRequestException(
        "Mova as contas vinculadas antes de excluir esta empresa",
      );
    }
    if (companies.length <= 1) {
      throw new BadRequestException("O usuário precisa manter ao menos uma empresa");
    }
    try {
      await this.repository.delete(company.id);
    } catch (error) {
      if (this.isPrismaErrorCode(error, "P2003")) {
        throw new BadRequestException(
          "Mova as contas vinculadas antes de excluir esta empresa",
        );
      }
      throw error;
    }
    await this.invalidateScopeCaches(userId);
  }

  async assignAccount(
    userId: string,
    accountId: string,
    companyId: string,
  ): Promise<void> {
    await this.requireCompany(userId, companyId);
    const assigned = await this.repository.assignAccount(userId, accountId, companyId);
    if (!assigned) throw new NotFoundException("Conta conectada não encontrada");
    await this.invalidateScopeCaches(userId);
  }

  async ensureDefaultForUser(userId: string): Promise<Company> {
    const existing = await this.repository.findFirstByUserId(userId);
    if (existing) return existing;

    const normalizedName = this.normalizeName(DEFAULT_COMPANY_NAME).normalizedName;
    try {
      return await this.repository.create(userId, DEFAULT_COMPANY_NAME, normalizedName);
    } catch (error) {
      if (this.isUniqueConstraint(error)) {
        const concurrent = await this.repository.findFirstByUserId(userId);
        if (concurrent) return concurrent;
      }
      throw error;
    }
  }

  async resolveForConnection(userId: string, companyId?: string): Promise<Company> {
    return companyId
      ? this.requireCompany(userId, companyId)
      : this.ensureDefaultForUser(userId);
  }

  private requireCompany(userId: string, companyId: string): Promise<Company> {
    return this.repository.findByIdForUser(userId, companyId).then((company) => {
      if (!company) throw new NotFoundException("Empresa não encontrada");
      return company;
    });
  }

  private async assertNameAvailable(userId: string, normalizedName: string): Promise<void> {
    if (await this.repository.findByNormalizedName(userId, normalizedName)) {
      throw new ConflictException("Já existe uma empresa com este nome");
    }
  }

  private normalizeName(rawName: string): { name: string; normalizedName: string } {
    const name = rawName.trim().replace(/\s+/g, " ");
    if (!name) throw new BadRequestException("Nome da empresa não pode ficar vazio");
    if (name.length > MAX_COMPANY_NAME_LENGTH) {
      throw new BadRequestException("Nome da empresa deve ter no máximo 80 caracteres");
    }
    return { name, normalizedName: name.toLocaleLowerCase("pt-BR") };
  }

  private async invalidateScopeCaches(userId: string): Promise<void> {
    await Promise.all([
      this.cacheService.delPattern(`dashboard:${userId}:*`),
      this.cacheService.delPattern(`dashboard:heatmap:${userId}:*`),
      this.cacheService.delPattern(`ads:${userId}:*`),
    ]);
  }

  private rethrowUniqueName(error: unknown): never {
    if (this.isUniqueConstraint(error)) {
      throw new ConflictException("Já existe uma empresa com este nome");
    }
    throw error;
  }

  private isUniqueConstraint(error: unknown): error is Prisma.PrismaClientKnownRequestError {
    return this.isPrismaErrorCode(error, "P2002");
  }

  private isPrismaErrorCode(
    error: unknown,
    code: string,
  ): error is Prisma.PrismaClientKnownRequestError {
    return (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === code
    );
  }
}
