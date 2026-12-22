export interface ConfirmedSaleNotificationInput {
  userId: string;
  marketplaceAccountId: string;
  externalOrderId: string;
}

export interface ISaleNotificationService {
  notifyConfirmedSale(input: ConfirmedSaleNotificationInput): Promise<boolean>;
}
