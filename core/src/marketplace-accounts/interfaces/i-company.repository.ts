import type { Company, Marketplace } from "@prisma/client";

export interface CompanyAccountSummary {
  id: string;
  companyId: string;
  marketplace: Marketplace;
  externalId: string;
  sellerName: string | null;
  isActive: boolean;
}

export interface CompanyWithAccounts extends Company {
  marketplaceAccounts: CompanyAccountSummary[];
}

export interface ICompanyRepository {
  findAllByUserId(userId: string): Promise<CompanyWithAccounts[]>;
  findByIdForUser(userId: string, companyId: string): Promise<Company | null>;
  findFirstByUserId(userId: string): Promise<Company | null>;
  findByNormalizedName(userId: string, normalizedName: string): Promise<Company | null>;
  create(userId: string, name: string, normalizedName: string): Promise<Company>;
  updateName(id: string, name: string, normalizedName: string): Promise<Company>;
  countAccounts(companyId: string): Promise<number>;
  assignAccount(userId: string, accountId: string, companyId: string): Promise<boolean>;
  delete(id: string): Promise<void>;
}
