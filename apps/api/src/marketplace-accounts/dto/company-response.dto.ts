import type { CompanyWithAccounts } from "@orbmetrics/core";
import type { Company } from "@prisma/client";

export interface CompanyResponseDto {
  id: string;
  name: string;
  createdAt: Date;
  updatedAt: Date;
  marketplaceAccounts?: CompanyWithAccounts["marketplaceAccounts"];
}

export function toCompanyResponseDto(
  company: Company | CompanyWithAccounts,
): CompanyResponseDto {
  return {
    id: company.id,
    name: company.name,
    createdAt: company.createdAt,
    updatedAt: company.updatedAt,
    ...("marketplaceAccounts" in company
      ? { marketplaceAccounts: company.marketplaceAccounts }
      : {}),
  };
}
