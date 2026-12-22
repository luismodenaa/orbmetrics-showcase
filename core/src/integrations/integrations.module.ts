import { Module } from "@nestjs/common";
import { MercadoLivreModule } from "./mercadolivre/mercadolivre.module";
import { ShopeeModule } from "./shopee/shopee.module";
import { IntegrationsService } from "./integrations.service";

@Module({
  imports: [MercadoLivreModule, ShopeeModule],
  providers: [IntegrationsService],
  exports: [IntegrationsService, MercadoLivreModule, ShopeeModule],
})
export class IntegrationsModule {}
