export type CaktoBillingCycle = {
  id: string;
  cycleNumber: number;
  dueDate: string;
  amount: string;
  status: string;
  totalAttempts: number;
  completedAt: string | null;
};

export type CaktoSubscriptionDetails = {
  id: string;
  status: string;
  amount: string;
  paymentMethod: string | null;
  nextPaymentDate: string | null;
  paidPaymentsQuantity: number;
  canceledAt: string | null;
  updatedAt: string | null;
};

export type CaktoOrderDetails = {
  id: string;
  status: string;
  amount: string | null;
  paymentMethod: string | null;
  paidAt: string | null;
  refundedAt: string | null;
  chargedbackAt: string | null;
  canceledAt: string | null;
  updatedAt: string | null;
  subscriptionId: string | null;
  checkoutReference: string | null;
  customerName: string | null;
  customerEmail: string | null;
  offerId: string | null;
};

export interface ICaktoBillingGateway {
  isConfigured(): boolean;
  retrieveOrder(orderId: string): Promise<CaktoOrderDetails>;
  refundOrder(orderId: string): Promise<void>;
  retrieveSubscription(subscriptionId: string): Promise<CaktoSubscriptionDetails>;
  listBillingCycles(subscriptionId: string): Promise<CaktoBillingCycle[]>;
  changePlan(subscriptionId: string, offerId: string): Promise<void>;
  changePaymentMethod(
    subscriptionId: string,
    paymentMethod: "credit_card" | "pix",
  ): Promise<void>;
  cancelSubscription(subscriptionId: string): Promise<void>;
}
