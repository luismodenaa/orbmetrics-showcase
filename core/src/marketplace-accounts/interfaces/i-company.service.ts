import type { Company } from "@prisma/client";
import type { CompanyWithAccounts } from "./i-company.repository";

export interface ICompanyService {
  list(userId: string): Promise<CompanyWithAccounts[]>;
  create(userId: string, name: string): Promise<Company>;
  rename(userId: string, companyId: string, name: string): Promise<Company>;
  delete(userId: string, companyId: string): Promise<void>;
  assignAccount(userId: string, accountId: string, companyId: string): Promise<void>;
  ensureDefaultForUser(userId: string): Promise<Company>;
  resolveForConnection(userId: string, companyId?: string): Promise<Company>;
}
