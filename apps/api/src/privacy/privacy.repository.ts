import { Injectable } from "@nestjs/common";
import { PrismaService } from "@orbmetrics/core";
import {
  PrivacyRequestStatus,
  type Marketplace,
  type Prisma,
  type User,
} from "@prisma/client";

export interface PrivacyDeletionScope {
  user: Pick<User, "id" | "email" | "name">;
  marketplaceAccounts: Array<{
    id: string;
    marketplace: Marketplace;
    externalId: string;
    advertiserId: string | null;
  }>;
  marketplaceAccountIds: string[];
  externalUserIds: string[];
  advertiserIds: string[];
  orderExternalIds: string[];
  supportAttachmentKeys: string[];
}

export interface CompleteDeletionAuditInput {
  privacyRequestId: string;
  completedAt: Date;
  metadata: Prisma.InputJsonValue;
}

@Injectable()
export class PrivacyRepository {
  constructor(private readonly prisma: PrismaService) {}

  getUserIdentity(
    userId: string,
  ): Promise<Pick<User, "id" | "email" | "name" | "timezone" | "role"> | null> {
    return this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        name: true,
        timezone: true,
        role: true,
      },
    });
  }

  async getPortableData(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        name: true,
        timezone: true,
        role: true,
        emailVerifiedAt: true,
        pendingEmail: true,
        createdAt: true,
        updatedAt: true,
        marketplaceAccounts: {
          select: {
            id: true,
            marketplace: true,
            externalId: true,
            sellerName: true,
            isActive: true,
            syncStatus: true,
            syncProgress: true,
            lastSyncAt: true,
            advertiserId: true,
            advertiserSiteId: true,
            hasProductAds: true,
            tokenStatus: true,
            taxRegime: true,
            taxRatePercent: true,
            taxConfigNotes: true,
            taxIrpjPercent: true,
            taxCsllPercent: true,
            taxPisPercent: true,
            taxCofinsPercent: true,
            taxIcmsPercent: true,
            taxIssPercent: true,
            taxConfiguredAt: true,
            reputationLevelId: true,
            reputationPowerSeller: true,
            reputationPositiveRate: true,
            reputationNegativeRate: true,
            reputationNeutralRate: true,
            reputationClaimsRate: true,
            reputationDelayedRate: true,
            reputationCancellationsRate: true,
            reputationTotalSales: true,
            reputationCompletedSales: true,
            reputationSales60d: true,
            reputationLastSyncedAt: true,
            createdAt: true,
            updatedAt: true,
          },
          orderBy: { createdAt: "asc" },
        },
      },
    });

    if (!user) return null;

    const marketplaceAccountIds = user.marketplaceAccounts.map((account) => account.id);
    const accountWhere = { in: marketplaceAccountIds };

    const [
      trustedDevices,
      authChallenges,
      authIdentities,
      authSessions,
      notifications,
      waitlistEntry,
      cookieConsentPreferences,
      cookieConsentEvents,
      memberOf,
      ownedRoles,
      ownedInvites,
      financialCategories,
      financialEntries,
      financialRecurrences,
      financialStatementSnapshots,
      marketplaceTaxHistory,
      onboardingStates,
      items,
      orders,
      promotions,
      dailyRevenueSnapshots,
      weeklyRevenueSnapshots,
      monthlyRevenueSnapshots,
      revenueAwardAggregates,
      itemPerformanceSnapshots,
      dailyAdSnapshots,
      dailyAdCampaignSnapshots,
      dailyAdItemSnapshots,
      supportTickets,
      syncEvents,
      operationalSyncFailures,
    ] = await Promise.all([
      this.prisma.trustedDevice.findMany({
        where: { userId },
        select: {
          firstSeenAt: true,
          lastSeenAt: true,
          trustedAt: true,
          expiresAt: true,
          revokedAt: true,
          lastCountry: true,
          lastRegion: true,
          lastCity: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { createdAt: "asc" },
      }),
      this.prisma.authChallenge.findMany({
        where: { userId },
        select: {
          type: true,
          targetEmail: true,
          expiresAt: true,
          attempts: true,
          maxAttempts: true,
          usedAt: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { createdAt: "asc" },
      }),
      this.prisma.authIdentity.findMany({
        where: { userId },
        select: {
          provider: true,
          providerSubject: true,
          providerEmail: true,
          emailVerifiedAt: true,
          isPrivateEmail: true,
          lastUsedAt: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { createdAt: "asc" },
      }),
      this.prisma.authSession.findMany({
        where: { userId },
        select: {
          rememberMe: true,
          idleExpiresAt: true,
          absoluteExpiresAt: true,
          lastSeenAt: true,
          revokedAt: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { createdAt: "asc" },
      }),
      this.prisma.notification.findMany({
        where: { userId },
        select: {
          type: true,
          title: true,
          body: true,
          read: true,
          createdAt: true,
        },
        orderBy: { createdAt: "asc" },
      }),
      this.prisma.waitlistEntry.findUnique({
        where: { email: user.email },
        select: { email: true, createdAt: true },
      }),
      this.prisma.cookieConsentPreference.findMany({
        where: { userId },
        select: {
          necessary: true,
          analytics: true,
          marketing: true,
          preferences: true,
          policyVersion: true,
          bannerVersion: true,
          lastAction: true,
          expiresAt: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { createdAt: "asc" },
      }),
      this.prisma.cookieConsentEvent.findMany({
        where: { userId },
        select: {
          action: true,
          necessary: true,
          analytics: true,
          marketing: true,
          preferences: true,
          policyVersion: true,
          bannerVersion: true,
          pagePath: true,
          retentionUntil: true,
          createdAt: true,
        },
        orderBy: { createdAt: "asc" },
      }),
      this.prisma.member.findUnique({
        where: { userId },
        select: {
          isActive: true,
          deletedAt: true,
          createdAt: true,
          owner: { select: { name: true, email: true } },
          role: { select: { name: true } },
        },
      }),
      this.prisma.role.findMany({
        where: { ownerId: userId },
        select: {
          name: true,
          createdAt: true,
          updatedAt: true,
          members: {
            select: {
              isActive: true,
              deletedAt: true,
              createdAt: true,
              user: { select: { name: true, email: true } },
            },
            orderBy: { createdAt: "asc" },
          },
        },
        orderBy: { createdAt: "asc" },
      }),
      this.prisma.memberInvite.findMany({
        where: { ownerId: userId },
        select: {
          email: true,
          expiresAt: true,
          createdAt: true,
        },
        orderBy: { createdAt: "asc" },
      }),
      this.prisma.financialCategory.findMany({
        where: { userId },
        select: {
          id: true,
          name: true,
          type: true,
          dreGroup: true,
          isSystem: true,
          active: true,
          sortOrder: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      }),
      this.prisma.financialEntry.findMany({
        where: { userId },
        select: {
          marketplaceAccountId: true,
          categoryId: true,
          type: true,
          origin: true,
          competenceDate: true,
          cashDate: true,
          dueDate: true,
          amount: true,
          status: true,
          description: true,
          notes: true,
          recurrenceId: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { createdAt: "asc" },
      }),
      this.prisma.financialRecurrence.findMany({
        where: { userId },
        select: {
          id: true,
          marketplaceAccountId: true,
          categoryId: true,
          type: true,
          amount: true,
          description: true,
          frequency: true,
          dayOfMonth: true,
          startDate: true,
          endDate: true,
          nextRunAt: true,
          active: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { createdAt: "asc" },
      }),
      this.prisma.financialStatementSnapshot.findMany({
        where: { userId },
        select: {
          marketplaceAccountId: true,
          periodStart: true,
          periodEnd: true,
          monthKey: true,
          granularity: true,
          status: true,
          computedAt: true,
          grossRevenue: true,
          salesDeductions: true,
          netRevenue: true,
          marketplaceFees: true,
          shippingCosts: true,
          adsSpend: true,
          cogs: true,
          taxes: true,
          grossProfit: true,
          operationalExpenses: true,
          financialExpenses: true,
          otherIncome: true,
          otherExpenses: true,
          manualIncome: true,
          manualExpenses: true,
          importedAdjustments: true,
          netProfit: true,
          contributionMarginPercent: true,
          netMarginPercent: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: [{ monthKey: "asc" }, { computedAt: "asc" }],
      }),
      marketplaceAccountIds.length > 0
        ? this.prisma.marketplaceAccountTaxHistory.findMany({
            where: { marketplaceAccountId: accountWhere },
            select: {
              marketplaceAccountId: true,
              taxRegime: true,
              taxRatePercent: true,
              taxConfigNotes: true,
              taxIrpjPercent: true,
              taxCsllPercent: true,
              taxPisPercent: true,
              taxCofinsPercent: true,
              taxIcmsPercent: true,
              taxIssPercent: true,
              effectiveFrom: true,
              createdAt: true,
            },
            orderBy: { effectiveFrom: "asc" },
          })
        : Promise.resolve([]),
      marketplaceAccountIds.length > 0
        ? this.prisma.marketplaceOnboardingState.findMany({
            where: { marketplaceAccountId: accountWhere },
            select: {
              marketplaceAccountId: true,
              marketplace: true,
              status: true,
              currentPhase: true,
              snapshotsCompleted: true,
              lastErrorPhase: true,
              startedAt: true,
              lastCheckpointAt: true,
              completedAt: true,
              createdAt: true,
              updatedAt: true,
            },
            orderBy: { createdAt: "asc" },
          })
        : Promise.resolve([]),
      this.prisma.item.findMany({
        where: { userId },
        select: {
          id: true,
          externalId: true,
          marketplaceAccountId: true,
          marketplace: true,
          title: true,
          price: true,
          currencyId: true,
          status: true,
          thumbnail: true,
          categoryId: true,
          permalink: true,
          availableQty: true,
          soldQty: true,
          visits: true,
          healthScore: true,
          sku: true,
          cost: true,
          variations: {
            select: {
              externalVariationId: true,
              sku: true,
              cost: true,
              price: true,
              attributeCombinations: true,
            },
            orderBy: { externalVariationId: "asc" },
          },
          syncedAt: true,
        },
        orderBy: { syncedAt: "asc" },
      }),
      this.prisma.order.findMany({
        where: { userId },
        select: {
          id: true,
          externalId: true,
          marketplaceAccountId: true,
          marketplace: true,
          status: true,
          totalAmount: true,
          taxesAmount: true,
          shippingCost: true,
          shippingId: true,
          currencyId: true,
          orderItems: true,
          dateCreated: true,
          dateClosed: true,
          dateLastUpdated: true,
          syncedAt: true,
        },
        orderBy: { dateCreated: "asc" },
      }),
      this.prisma.promotion.findMany({
        where: { userId },
        select: {
          mlId: true,
          marketplaceAccountId: true,
          marketplace: true,
          type: true,
          status: true,
          name: true,
          startDate: true,
          finishDate: true,
          deadlineDate: true,
          subType: true,
          benefitType: true,
          benefitMeliPercent: true,
          benefitSellerPercent: true,
          syncedAt: true,
          createdAt: true,
          updatedAt: true,
          items: {
            select: {
              mlItemId: true,
              offerId: true,
              status: true,
              originalPrice: true,
              dealPrice: true,
              discountPercent: true,
              fixedPercentage: true,
              fixedAmount: true,
              minDiscountedPrice: true,
              maxDiscountedPrice: true,
              suggestedPrice: true,
              topDealPrice: true,
              stockMin: true,
              stockMax: true,
              remainingStock: true,
              syncedAt: true,
              updatedAt: true,
            },
            orderBy: { syncedAt: "asc" },
          },
        },
        orderBy: { createdAt: "asc" },
      }),
      this.prisma.dailyRevenueSnapshot.findMany({
        where: { userId },
        select: {
          marketplaceAccountId: true,
          marketplace: true,
          date: true,
          revenue: true,
          orders: true,
          totalUnits: true,
          avgTicket: true,
          cancelledOrders: true,
          visits: true,
          adSpend: true,
          grossProfit: true,
          profitMargin: true,
          updatedAt: true,
        },
        orderBy: { date: "asc" },
      }),
      this.prisma.weeklyRevenueSnapshot.findMany({
        where: { userId },
        select: {
          marketplaceAccountId: true,
          marketplace: true,
          weekStart: true,
          revenue: true,
          orders: true,
          totalUnits: true,
          avgTicket: true,
          cancelledOrders: true,
          visits: true,
          updatedAt: true,
        },
        orderBy: { weekStart: "asc" },
      }),
      this.prisma.monthlyRevenueSnapshot.findMany({
        where: { userId },
        select: {
          marketplaceAccountId: true,
          marketplace: true,
          monthStart: true,
          revenue: true,
          orders: true,
          totalUnits: true,
          avgTicket: true,
          cancelledOrders: true,
          visits: true,
          updatedAt: true,
        },
        orderBy: { monthStart: "asc" },
      }),
      this.prisma.marketplaceRevenueAwardAggregate.findMany({
        where: { userId },
        select: {
          marketplaceAccountId: true,
          marketplace: true,
          lifetimeRevenue: true,
          currentTier: true,
          nextTier: true,
          progressRatio: true,
          computedAt: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { computedAt: "asc" },
      }),
      this.prisma.itemPerformanceSnapshot.findMany({
        where: { userId },
        select: {
          marketplaceAccountId: true,
          externalId: true,
          marketplace: true,
          date: true,
          revenue: true,
          soldQty: true,
          visits: true,
          updatedAt: true,
        },
        orderBy: { date: "asc" },
      }),
      this.prisma.dailyAdSnapshot.findMany({
        where: { userId },
        select: {
          marketplaceAccountId: true,
          marketplace: true,
          date: true,
          adSpend: true,
          clicks: true,
          prints: true,
          ctr: true,
          cpc: true,
          acos: true,
          roas: true,
          cvr: true,
          directAmount: true,
          indirectAmount: true,
          totalAmount: true,
          organicUnitsAmount: true,
          sov: true,
          updatedAt: true,
        },
        orderBy: { date: "asc" },
      }),
      this.prisma.dailyAdCampaignSnapshot.findMany({
        where: { userId },
        select: {
          marketplaceAccountId: true,
          marketplace: true,
          campaignId: true,
          campaignName: true,
          status: true,
          date: true,
          adSpend: true,
          clicks: true,
          prints: true,
          ctr: true,
          cpc: true,
          acos: true,
          acosTarget: true,
          roas: true,
          directAmount: true,
          indirectAmount: true,
          totalAmount: true,
          unitsQuantity: true,
          strategy: true,
          budget: true,
          roasTarget: true,
          organicUnitsQuantity: true,
          organicUnitsAmount: true,
          organicItemsQuantity: true,
          advertisingItemsQuantity: true,
          cvr: true,
          sov: true,
          updatedAt: true,
        },
        orderBy: { date: "asc" },
      }),
      this.prisma.dailyAdItemSnapshot.findMany({
        where: { userId },
        select: {
          marketplaceAccountId: true,
          marketplace: true,
          itemId: true,
          campaignId: true,
          date: true,
          adSpend: true,
          clicks: true,
          prints: true,
          ctr: true,
          cpc: true,
          acos: true,
          roas: true,
          directAmount: true,
          indirectAmount: true,
          totalAmount: true,
          unitsQuantity: true,
          organicUnitsQuantity: true,
          organicUnitsAmount: true,
          organicItemsQuantity: true,
          advertisingItemsQuantity: true,
          updatedAt: true,
        },
        orderBy: { date: "asc" },
      }),
      this.prisma.supportTicket.findMany({
        where: { userId },
        select: {
          status: true,
          reason: true,
          subject: true,
          description: true,
          userMessagesRemaining: true,
          userChatLocked: true,
          lastReadByUserAt: true,
          lastReadByAdminAt: true,
          lastUserMessageAt: true,
          lastAdminMessageAt: true,
          createdAt: true,
          updatedAt: true,
          closedAt: true,
          messages: {
            select: {
              authorType: true,
              body: true,
              visibleToUser: true,
              createdAt: true,
            },
            orderBy: { createdAt: "asc" },
          },
          attachments: {
            select: {
              uploadedByType: true,
              fileName: true,
              contentType: true,
              sizeBytes: true,
              createdAt: true,
            },
            orderBy: { createdAt: "asc" },
          },
          history: {
            select: {
              fromStatus: true,
              toStatus: true,
              createdAt: true,
            },
            orderBy: { createdAt: "asc" },
          },
        },
        orderBy: { createdAt: "asc" },
      }),
      this.prisma.syncEvent.findMany({
        where: {
          OR: [
            { userId },
            { marketplaceAccountId: accountWhere },
          ],
        },
        select: {
          status: true,
          createdAt: true,
        },
        orderBy: { createdAt: "asc" },
      }),
      this.prisma.operationalSyncFailure.findMany({
        where: {
          OR: [
            { userId },
            { marketplaceAccountId: accountWhere },
          ],
        },
        select: {
          status: true,
          retryable: true,
          resolvedAt: true,
          lastSeenAt: true,
        },
        orderBy: { createdAt: "asc" },
      }),
    ]);

    const { marketplaceAccounts, ...profile } = user;

    return {
      user: profile,
      security: {
        trustedDevices,
        authChallenges,
        authIdentities,
        authSessions,
      },
      notifications,
      waitlistEntry,
      privacy: {
        cookieConsentPreferences,
        cookieConsentEvents,
      },
      team: {
        memberOf,
        ownedRoles,
        ownedInvites,
      },
      financial: {
        categories: financialCategories,
        entries: financialEntries,
        recurrences: financialRecurrences,
        statementSnapshots: financialStatementSnapshots,
      },
      marketplaces: {
        accounts: marketplaceAccounts,
        taxHistory: marketplaceTaxHistory,
        onboardingStates,
      },
      catalog: {
        items,
      },
      orders,
      promotions,
      analytics: {
        dailyRevenueSnapshots,
        weeklyRevenueSnapshots,
        monthlyRevenueSnapshots,
        revenueAwardAggregates,
        itemPerformanceSnapshots,
        dailyAdSnapshots,
        dailyAdCampaignSnapshots,
        dailyAdItemSnapshots,
      },
      support: {
        tickets: supportTickets,
      },
      operational: {
        syncEvents,
        syncFailures: operationalSyncFailures,
      },
    };
  }

  async getDeletionScope(userId: string): Promise<PrivacyDeletionScope | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        name: true,
        marketplaceAccounts: {
          select: {
            id: true,
            marketplace: true,
            externalId: true,
            advertiserId: true,
          },
        },
      },
    });

    if (!user) return null;

    const marketplaceAccountIds = user.marketplaceAccounts.map((account) => account.id);
    const externalUserIds = Array.from(
      new Set(user.marketplaceAccounts.map((account) => account.externalId)),
    );
    const advertiserIds = Array.from(
      new Set(
        user.marketplaceAccounts
          .map((account) => account.advertiserId)
          .filter((value): value is string => Boolean(value)),
      ),
    );

    const [orderRows, attachmentRows] = await Promise.all([
      marketplaceAccountIds.length > 0
        ? this.prisma.order.findMany({
            where: { marketplaceAccountId: { in: marketplaceAccountIds } },
            select: { externalId: true },
          })
        : Promise.resolve([]),
      this.prisma.supportAttachment.findMany({
        where: { ticket: { userId } },
        select: { storageKey: true },
      }),
    ]);

    return {
      user,
      marketplaceAccounts: user.marketplaceAccounts,
      marketplaceAccountIds,
      externalUserIds,
      advertiserIds,
      orderExternalIds: orderRows.map((order) => order.externalId),
      supportAttachmentKeys: attachmentRows.map((attachment) => attachment.storageKey),
    };
  }

  async deleteUserData(
    userId: string,
    scope: PrivacyDeletionScope,
    auditCompletion: CompleteDeletionAuditInput,
  ): Promise<void> {
    await this.prisma.$transaction(
      async (tx) => {
        const accountWhere = { in: scope.marketplaceAccountIds };

        await tx.supportTicket.updateMany({
          where: { assignedAdminId: userId },
          data: { assignedAdminId: null },
        });
        await tx.supportMessage.updateMany({
          where: {
            OR: [{ authorUserId: userId }, { authorAdminId: userId }],
          },
          data: { authorUserId: null, authorAdminId: null },
        });
        await tx.supportStatusHistory.updateMany({
          where: { changedByAdminId: userId },
          data: { changedByAdminId: null },
        });

        await tx.supportAttachment.deleteMany({ where: { ticket: { userId } } });
        await tx.supportStatusHistory.deleteMany({ where: { ticket: { userId } } });
        await tx.supportMessage.deleteMany({ where: { ticket: { userId } } });
        await tx.supportTicket.deleteMany({ where: { userId } });

        await tx.financialEntry.deleteMany({
          where: {
            OR: [
              { userId },
              { marketplaceAccountId: accountWhere },
            ],
          },
        });
        await tx.financialRecurrence.deleteMany({
          where: {
            OR: [
              { userId },
              { marketplaceAccountId: accountWhere },
            ],
          },
        });
        await tx.financialStatementSnapshot.deleteMany({
          where: {
            OR: [
              { userId },
              { marketplaceAccountId: accountWhere },
            ],
          },
        });
        await tx.financialCategory.deleteMany({ where: { userId } });

        await tx.promotionItem.deleteMany({
          where: { marketplaceAccountId: accountWhere },
        });
        await tx.promotion.deleteMany({
          where: {
            OR: [
              { userId },
              { marketplaceAccountId: accountWhere },
            ],
          },
        });

        await tx.dailyAdItemSnapshot.deleteMany({
          where: {
            OR: [
              { userId },
              { marketplaceAccountId: accountWhere },
            ],
          },
        });
        await tx.dailyAdCampaignSnapshot.deleteMany({
          where: {
            OR: [
              { userId },
              { marketplaceAccountId: accountWhere },
            ],
          },
        });
        await tx.dailyAdSnapshot.deleteMany({
          where: {
            OR: [
              { userId },
              { marketplaceAccountId: accountWhere },
            ],
          },
        });
        await tx.itemPerformanceSnapshot.deleteMany({
          where: {
            OR: [
              { userId },
              { marketplaceAccountId: accountWhere },
            ],
          },
        });
        await tx.marketplaceRevenueAwardAggregate.deleteMany({
          where: {
            OR: [
              { userId },
              { marketplaceAccountId: accountWhere },
            ],
          },
        });
        await tx.monthlyRevenueSnapshot.deleteMany({
          where: {
            OR: [
              { userId },
              { marketplaceAccountId: accountWhere },
            ],
          },
        });
        await tx.weeklyRevenueSnapshot.deleteMany({
          where: {
            OR: [
              { userId },
              { marketplaceAccountId: accountWhere },
            ],
          },
        });
        await tx.dailyRevenueSnapshot.deleteMany({
          where: {
            OR: [
              { userId },
              { marketplaceAccountId: accountWhere },
            ],
          },
        });

        await tx.order.deleteMany({
          where: {
            OR: [
              { userId },
              { marketplaceAccountId: accountWhere },
            ],
          },
        });
        await tx.item.deleteMany({
          where: {
            OR: [
              { userId },
              { marketplaceAccountId: accountWhere },
            ],
          },
        });

        await tx.marketplaceOnboardingState.deleteMany({
          where: { marketplaceAccountId: accountWhere },
        });
        await tx.marketplaceAccountTaxHistory.deleteMany({
          where: { marketplaceAccountId: accountWhere },
        });
        await tx.marketplaceApiExchangeLog.deleteMany({
          where: { marketplaceAccountId: accountWhere },
        });
        await tx.marketplaceWebhookLog.deleteMany({
          where: {
            OR: [
              { userId },
              { marketplaceAccountId: accountWhere },
              { externalUserId: { in: scope.externalUserIds } },
            ],
          },
        });
        await tx.operationalSyncFailure.updateMany({
          where: { resolvedByUserId: userId },
          data: { resolvedByUserId: null },
        });
        await tx.operationalSyncFailure.deleteMany({
          where: {
            OR: [
              { userId },
              { marketplaceAccountId: accountWhere },
            ],
          },
        });
        await tx.syncEvent.deleteMany({
          where: {
            OR: [
              { userId },
              { marketplaceAccountId: accountWhere },
            ],
          },
        });

        await tx.dashboardSnapshot.deleteMany({ where: { userId } });
        await tx.notification.deleteMany({ where: { userId } });
        await tx.authChallenge.deleteMany({ where: { userId } });
        await tx.trustedDevice.deleteMany({ where: { userId } });
        await tx.member.deleteMany({
          where: {
            OR: [{ userId }, { ownerId: userId }],
          },
        });
        await tx.memberInvite.deleteMany({
          where: {
            OR: [
              { ownerId: userId },
              { email: scope.user.email },
            ],
          },
        });
        await tx.role.deleteMany({ where: { ownerId: userId } });
        await tx.waitlistEntry.deleteMany({ where: { email: scope.user.email } });

        await tx.marketplaceAccount.deleteMany({ where: { userId } });
        await tx.privacyRequest.update({
          where: { id: auditCompletion.privacyRequestId },
          data: {
            status: PrivacyRequestStatus.COMPLETED,
            completedAt: auditCompletion.completedAt,
            failedAt: null,
            failureReason: null,
            metadata: auditCompletion.metadata,
          },
        });
        await tx.user.delete({ where: { id: userId } });
      },
      { maxWait: 5_000, timeout: 30_000 },
    );
  }
}
