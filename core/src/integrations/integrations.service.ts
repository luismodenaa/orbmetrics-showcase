import { Injectable, NotFoundException } from "@nestjs/common";
import { Marketplace } from "@prisma/client";
import { IMarketplaceIntegration } from "./base/marketplace.interface";
import { MercadoLivreIntegration } from "./mercadolivre/mercadolivre.integration";
import { ShopeeIntegration } from "./shopee/shopee.integration";

@Injectable()
export class IntegrationsService {
  private readonly providers: Map<Marketplace, IMarketplaceIntegration>;

  constructor(
    private readonly mlIntegration: MercadoLivreIntegration,
    private readonly shopeeIntegration: ShopeeIntegration,
  ) {
    this.providers = new Map<Marketplace, IMarketplaceIntegration>([
      [Marketplace.MERCADO_LIVRE, mlIntegration],
      [Marketplace.SHOPEE, shopeeIntegration],
    ]);
  }

  /**
   * Retorna a integração correta para o marketplace solicitado.
   * Lança NotFoundException se o marketplace não estiver implementado.
   */
  resolve(marketplace: Marketplace): IMarketplaceIntegration {
    const integration = this.providers.get(marketplace);
    if (!integration) {
      throw new NotFoundException(
        `Marketplace ${marketplace} não suportado ainda`,
      );
    }
    return integration;
  }

  /**
   * Lista todos os marketplaces suportados.
   */
  getSupportedMarketplaces(): Marketplace[] {
    return Array.from(this.providers.keys());
  }
}
