import { SubscriptionStatus, type Prisma } from "@prisma/client";

/** Espelha os acessos vigentes de resolveBillingEntitlement para consultas e filtros administrativos. */
export function billingEntitlementFilters(now: Date) {
  return {
    manual: {
      manualAccess: {
        is: { revokedAt: null, OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
      },
    },
    trial: {
      status: SubscriptionStatus.TRIALING,
      trialEndsAt: { gt: now },
      OR: [{ freePlanEligible: null }, { freePlanEligible: false }],
    },
    paid: {
      status: { in: [SubscriptionStatus.ACTIVE, SubscriptionStatus.CANCELED] },
      accessEndsAt: { not: null, gt: now },
    },
  } satisfies Record<string, Prisma.UserSubscriptionWhereInput>;
}
