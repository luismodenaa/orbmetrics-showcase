export const ORDER_CONFIRMED_STATUSES = [
  "confirmed",
  "paid",
  "partially_paid",
  "delivered",
  "payment_required",
  "payment_in_process",
  "in_process",
] as const;

export const ORDER_REVENUE_STATUSES = [
  "confirmed",
  "paid",
  "partially_paid",
  "delivered",
  "partially_refunded",
] as const;

export const ORDER_CANCELLED_STATUSES = [
  "cancelled",
  "pending_cancel",
  "invalid",
] as const;

export const ORDER_REFUNDED_STATUSES = [
  "refunded",
  "partially_refunded",
] as const;

export const ORDER_STATUS_GROUPS = {
  confirmed: ORDER_CONFIRMED_STATUSES,
  cancelled: ORDER_CANCELLED_STATUSES,
  refunded: ORDER_REFUNDED_STATUSES,
} as const;

export type OrderStatusGroup = keyof typeof ORDER_STATUS_GROUPS;

export function resolveOrderStatusValues(status?: string): string[] | null {
  if (!status) return null;
  const group = ORDER_STATUS_GROUPS[status as OrderStatusGroup];
  return group ? [...group] : [status];
}
