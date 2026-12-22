import { Injectable, BadRequestException } from "@nestjs/common";
import { Marketplace } from "@prisma/client";
import { MarketplaceAccountRepository } from "./marketplace-account.repository";
import type { MarketplaceAccount } from "./interfaces/i-marketplace-account.repository";
import { CompanyRepository } from "./company.repository";

export interface MarketplaceAccountScopeFilters {
  companyId?: string;
  marketplace?: Marketplace;
  marketplaceAccountId?: string;
}

export interface MarketplaceAccountScope {
  accountIds: string[];
  accounts: MarketplaceAccount[];
}

@Injectable()
export class MarketplaceAccountScopeService {
  constructor(
    private readonly accountRepository: MarketplaceAccountRepository,
    private readonly companyRepository: CompanyRepository,
  ) {}

  /**
   * Resolve the set of `marketplaceAccountId`s that should be used for a
   * scoped query.
   *
   * Resolution rules (in priority order):
   * 1. Validate the optional company ownership.
   * 2. An explicit account wins after validating company and marketplace consistency.
   * 3. Otherwise return all active accounts matching company and marketplace.
   */
  async resolve(
    userId: string,
    filters: MarketplaceAccountScopeFilters = {},
  ): Promise<string[]> {
    const scope = await this.resolveWithAccounts(userId, filters);
    return scope.accountIds;
  }

  async resolveWithAccounts(
    userId: string,
    filters: MarketplaceAccountScopeFilters = {},
  ): Promise<MarketplaceAccountScope> {
    const { companyId, marketplace, marketplaceAccountId } = filters;
    if (companyId) {
      const company = await this.companyRepository.findByIdForUser(userId, companyId);
      if (!company) {
        throw new BadRequestException("companyId inválido ou não pertence ao usuário");
      }
    }

    if (marketplaceAccountId) {
      const account = await this.accountRepository.findById(marketplaceAccountId);
      if (!account || account.userId !== userId) {
        throw new BadRequestException("marketplaceAccountId inválido ou não pertence ao usuário");
      }
      if (!account.isActive) {
        throw new BadRequestException(
          "marketplaceAccountId informado não está mais ativo para este usuário",
        );
      }
      if (marketplace && account.marketplace !== marketplace) {
        throw new BadRequestException(
          "marketplaceAccountId não pertence ao marketplace informado",
        );
      }
      if (companyId && account.companyId !== companyId) {
        throw new BadRequestException(
          "marketplaceAccountId não pertence à empresa informada",
        );
      }
      return { accountIds: [marketplaceAccountId], accounts: [account] };
    }

    const accounts = await this.accountRepository.findAllByScope(
      userId,
      companyId,
      marketplace,
    );
    const activeAccounts = accounts.filter((a) => a.isActive);
    return {
      accountIds: activeAccounts.map((a) => a.id),
      accounts: activeAccounts,
    };
  }
}
