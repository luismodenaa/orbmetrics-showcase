// ─── Shared types & utils ────────────────────────────────────────────────────
export * from "./shared/utils/date.utils";
export * from "./shared/utils/runtime-env.utils";
export * from "./shared/utils/item-catalog-search";
export * from "./shared/utils/brazil-state.utils";
export * from "./integrations/base/marketplace.types";
export * from "./integrations/base/marketplace.interface";

// ─── Infrastructure ───────────────────────────────────────────────────────────
export { PrismaModule } from "./prisma/prisma.module";
export { PrismaService } from "./prisma/prisma.service";
export { RequestQueryMonitorService } from "./prisma/request-query-monitor.service";
export type { RequestQueryContext } from "./prisma/request-query-monitor.service";
export { CacheModule } from "./cache/cache.module";
export { CacheService } from "./cache/cache.service";
export { PositioningAnalysisModule } from "./positioning/positioning-analysis.module";
export { PositioningAnalysisStateService } from "./positioning/positioning-analysis-state.service";
export {
  POSITIONING_ANALYSIS_JOB_NAME,
  POSITIONING_ANALYSIS_MAX_RESULTS,
} from "./positioning/positioning-analysis.types";
export type {
  PositioningAnalysisEvent,
  PositioningAnalysisHistoryEntry,
  PositioningAnalysisHistoryResponse,
  PositioningAnalysisJobData,
  PositioningAnalysisState,
  PositioningAnalysisStatus,
  PositioningListingRow,
  PositioningOwnListingRow,
  PositioningSearchResponse,
} from "./positioning/positioning-analysis.types";
export { AuditLogsModule } from "./audit-logs/audit-logs.module";
export { MarketplaceAuditLogRepository } from "./audit-logs/marketplace-audit-log.repository";
export { MarketplaceAuditLogService } from "./audit-logs/marketplace-audit-log.service";
export { PrivacyAuditModule } from "./privacy-audit/privacy-audit.module";
export { PrivacyAuditRepository } from "./privacy-audit/privacy-audit.repository";
export { PrivacyAuditService } from "./privacy-audit/privacy-audit.service";
export type {
  AccountDeletionAuditInput,
  DataExportAuditInput,
  PrivacyRequestCompletion,
  PrivacyRequestReceipt,
} from "./privacy-audit/privacy-audit.service";

// ─── Integrations ─────────────────────────────────────────────────────────────
export { IntegrationsModule } from "./integrations/integrations.module";
export { IntegrationsService } from "./integrations/integrations.service";
export { MercadoLivreApiService } from "./integrations/mercadolivre/mercadolivre-api.service";
export { MarketplaceRateLimitError } from "./integrations/base/marketplace-rate-limit.error";
export { MlRateLimitError } from "./integrations/mercadolivre/errors/ml-rate-limit.error";
export { ShopeeApiService } from "./integrations/shopee/shopee-api.service";
export { ShopeeRateLimitError } from "./integrations/shopee/errors/shopee-rate-limit.error";
export {
  classifyMarketplaceFailure,
  classifyMarketplaceFailureFromUnknown,
  extractMarketplaceFailureSignals,
} from "./integrations/marketplace-failure-classifier";
export type {
  MarketplaceFailureCategory,
  MarketplaceFailureResolution,
} from "./integrations/marketplace-failure-classifier";
export {
  ML_AUTH_HTTP_STATUSES,
  ML_NOT_FOUND_HTTP_STATUSES,
  ML_TRANSIENT_HTTP_STATUSES,
  ML_VALIDATION_HTTP_STATUSES,
  classifyMlFailure,
  classifyMlFailureFromUnknown,
  extractMlFailureSignals,
} from "./integrations/mercadolivre/ml-failure-classifier";
export type {
  MlFailureCategory,
  MlFailureResolution,
  MlFailureSignals,
} from "./integrations/mercadolivre/ml-failure-classifier";
export {
  MarketplaceAccountActionRequiredError,
  MARKETPLACE_ACCOUNT_ACTION_REQUIRED_REASONS,
} from "./integrations/base/marketplace-account-action-required.error";
export type { MarketplaceAccountActionRequiredReason } from "./integrations/base/marketplace-account-action-required.error";

// ─── Domain modules ───────────────────────────────────────────────────────────
export { MarketplaceAccountsModule } from "./marketplace-accounts/marketplace-accounts.module";
export { MarketplaceAccountService } from "./marketplace-accounts/marketplace-account.service";
export { MarketplaceAccountScopeService } from "./marketplace-accounts/marketplace-account-scope.service";
export { MarketplaceAccountTaxService } from "./marketplace-accounts/marketplace-account-tax.service";
export { MarketplaceAccountActionService } from "./marketplace-accounts/marketplace-account-action.service";
export { MARKETPLACE_ACCOUNT_ACTION_SERVICE } from "./marketplace-accounts/interfaces/i-marketplace-account-action.service";
export type { IMarketplaceAccountActionService } from "./marketplace-accounts/interfaces/i-marketplace-account-action.service";
export { MarketplaceAccountRepository } from "./marketplace-accounts/marketplace-account.repository";
export { CompanyRepository } from "./marketplace-accounts/company.repository";
export { CompanyService } from "./marketplace-accounts/company.service";
export type {
  CompanyAccountSummary,
  CompanyWithAccounts,
  ICompanyRepository,
} from "./marketplace-accounts/interfaces/i-company.repository";
export type { ICompanyService } from "./marketplace-accounts/interfaces/i-company.service";
export { MarketplaceOnboardingStateRepository } from "./marketplace-accounts/marketplace-onboarding-state.repository";
export {
  MarketplaceOnboardingStateService,
  ONBOARDING_PHASES,
} from "./marketplace-accounts/marketplace-onboarding-state.service";
export { TAX_REGIMES } from "./marketplace-accounts/tax-regime.types";
export type { TaxRegime } from "./marketplace-accounts/tax-regime.types";
export { TokenHealthService } from "./marketplace-accounts/token-health.service";
export type {
  SyncStatusRow,
  SellerReputationRow,
  ConnectMarketplaceResult,
  IMarketplaceAccountService,
} from "./marketplace-accounts/interfaces/i-marketplace-account.service";
export type { MarketplaceBillingAccessReconciliation } from "./marketplace-accounts/interfaces/i-marketplace-account.repository";

export { AdsSnapshotRepository } from "./snapshots/ads-snapshot.repository";
export type {
  UpsertDailyAdSnapshotData,
  UpsertDailyAdCampaignSnapshotData,
  UpsertDailyAdItemSnapshotData,
  DailyAdSnapshotRow,
  DailyAdAccountRollup,
  DailyAdCampaignSnapshotRow,
  DailyAdItemSnapshotRow,
  AdsSnapshotMetricsSummary,
} from "./snapshots/interfaces/i-ads-snapshot.repository";
export { AdsGoalsModule } from "./ads-goals/ads-goals.module";
export { AdsGoalRepository } from "./ads-goals/ads-goal.repository";
export type {
  AdsAccountGoalRow,
  AdsAccountGoalTargetPatch,
  AdsCampaignGoalRow,
  AdsGoalTargetPatch,
  IAdsGoalRepository,
  UpsertAdsCampaignGoalInput,
} from "./ads-goals/interfaces/i-ads-goal.repository";

export { OrdersModule } from "./orders/orders.module";
export { OrderService } from "./orders/order.service";
export type {
  PaginatedOrderList,
  SaleProfitability,
} from "./orders/interfaces/i-order.service";
export { OrderRepository } from "./orders/order.repository";
export { OrderCostsQuery } from "./orders/order-costs.query";
export {
  ORDER_CONFIRMED_STATUSES,
  ORDER_REVENUE_STATUSES,
  ORDER_CANCELLED_STATUSES,
  ORDER_REFUNDED_STATUSES,
  ORDER_STATUS_GROUPS,
  resolveOrderStatusValues,
} from "./orders/order-status-groups";
export type { OrderStatusGroup } from "./orders/order-status-groups";
export { allocateShippingCostByOrderRevenue } from "./orders/shipping-cost-allocation";
export { ShopeeOrderEventualConsistencyError } from "./integrations/shopee/errors/shopee-order-eventual-consistency.error";
export type {
  ShippingAllocationOrder,
  ShippingCostAllocation,
} from "./orders/shipping-cost-allocation";

export { ShippingCostMonitoringModule } from "./shipping-cost-monitoring/shipping-cost-monitoring.module";
export { ShippingCostMonitoringService } from "./shipping-cost-monitoring/shipping-cost-monitoring.service";
export { ShippingCostMonitoringRepository } from "./shipping-cost-monitoring/shipping-cost-monitoring.repository";
export { ShippingCostDetector } from "./shipping-cost-monitoring/shipping-cost-detector";
export {
  SHIPPING_COST_MONITOR_RULE,
  SHIPPING_COST_NO_VARIATION_KEY,
  ShippingCostOrderPendingError,
} from "./shipping-cost-monitoring/shipping-cost-monitoring.types";
export type {
  RecordListingPackageInput,
  RecordShipmentEvidenceInput,
  PlannedShippingCostProbe,
  PreparedShippingCostProbe,
  ShippingCostProbeReason,
  ShippingCostProbeSource,
  ShippingCostReconcileCandidate,
  ShippingCostReconcilePlan,
  ShippingCostReconcilePlanStats,
  ShippingCostMonitoringAlert,
  ShippingCostMonitoringListFilters,
  ShippingCostMonitoringSummary,
  ShippingCostMonitoringHistoryGroup,
  ShippingCostMonitoringHistoryPoint,
  ShippingCostProcessingResult,
} from "./shipping-cost-monitoring/shipping-cost-monitoring.types";
export type {
  ShippingCostEventDetailRecord,
  ShippingCostEventListRecord,
  ShippingCostEventsPage,
} from "./shipping-cost-monitoring/interfaces/i-shipping-cost-monitoring.repository";

export { ItemsModule } from "./items/items.module";
export { ItemService } from "./items/item.service";
export { ItemRepository } from "./items/item.repository";
export { PostPurchaseModule } from "./post-purchase/post-purchase.module";
export { PostPurchaseService } from "./post-purchase/post-purchase.service";
export { PostPurchaseRepository } from "./post-purchase/post-purchase.repository";
export {
  RETURN_INACTIVE_STATUSES,
  isActiveMarketplaceReturn,
} from "./post-purchase/post-purchase.types";
export type {
  PostPurchaseReconcileFailure,
  PostPurchaseReconcileResult,
  SyncPostPurchaseClaimResult,
  UpsertMarketplaceReturnInput,
  UpsertPostPurchaseClaimInput,
} from "./post-purchase/post-purchase.types";
export { UsersModule } from "./users/users.module";
export { UsersService } from "./users/users.service";
export { UsersRepository } from "./users/users.repository";
export { normalizeEmail } from "./shared/utils/email.utils";
export { UserPreferencesModule } from "./users/user-preferences.module";
export { UserPreferencesRepository } from "./users/user-preferences.repository";
export type {
  DigestEligibleUser,
  IUserPreferencesRepository,
  NotificationPreferencesSnapshot,
  SalesDigestPreferencesSnapshot,
} from "./users/interfaces/i-user-preferences.repository";

export { SalesNotificationsModule } from "./sales-notifications/sales-notifications.module";
export { SaleNotificationService } from "./sales-notifications/sale-notification.service";
export { buildSaleNotificationCopy } from "./sales-notifications/sale-notification-copy";
export type {
  ConfirmedSaleNotificationInput,
  ISaleNotificationService,
} from "./sales-notifications/interfaces/i-sale-notification.service";
export { SalesDigestReportRepository } from "./sales-digest/sales-digest-report.repository";
export { buildSalesDigestPushCopy } from "./sales-digest/sales-digest-push.builder";
export type {
  SalesDigestReportPayload,
  SalesDigestReportView,
} from "./sales-digest/sales-digest.types";
export { InAppAnnouncementsModule } from "./in-app-announcements/in-app-announcements.module";
export { InAppAnnouncementService } from "./in-app-announcements/in-app-announcement.service";
export { InAppAnnouncementRepository } from "./in-app-announcements/in-app-announcement.repository";
export type {
  InAppAnnouncementContentInput,
  InAppAnnouncementInteraction,
  InAppAnnouncementUserView,
  InAppAnnouncementView,
} from "./in-app-announcements/in-app-announcement.types";

export { OrderQuotaModule } from "./order-quota/order-quota.module";
export { OrderQuotaService } from "./order-quota/order-quota.service";
export { BillingModule } from "./billing/billing.module";
export { BillingService } from "./billing/billing.service";
export { BillingRepository } from "./billing/billing.repository";
export { CaktoBillingGateway } from "./billing/cakto-billing.gateway";
export type {
  CaktoBillingCycle,
  CaktoOrderDetails,
  CaktoSubscriptionDetails,
  ICaktoBillingGateway,
} from "./billing/interfaces/i-cakto-billing.gateway";
export {
  BILLING_TRIAL_DAYS,
  BILLING_MONTHLY_RENEWAL_DAYS,
  CAKTO_ORPHAN_REFUND_GRACE_MINUTES,
  CAKTO_ORPHAN_REFUND_MAX_ATTEMPTS,
  CAKTO_PROVIDER_SYNC_MAX_ATTEMPTS,
  CAKTO_WEBHOOK_MAX_ATTEMPTS,
  ADMIN_CAKTO_WEBHOOK_FILTERS,
} from "./billing/billing.types";
export type {
  AdminBillingOverview,
  AdminCaktoWebhookQuery,
  BillingAccess,
  BillingManagementOverview,
  BillingMarketplaceReconciliationResult,
  BillingMode,
  BillingOverview,
  BillingProviderSyncBatchResult,
  BillingTrialSetup,
  CaktoWebhookBatchResult,
  CaktoWebhookPayload,
  CaktoSubscriptionMutation,
  OrphanRefundBatchResult,
} from "./billing/billing.types";
export type {
  AffiliateCodeWithCount,
  IBillingRepository,
  PaidModeActivationResult,
  SubscriptionExpirationResult,
  SubscriptionCheckoutRecord,
  WebhookSubscriptionCandidates,
} from "./billing/interfaces/i-billing.repository";
export type { IBillingService } from "./billing/interfaces/i-billing.service";
export type { IBillingOperationLock } from "./billing/interfaces/i-billing-operation-lock";

export { FinancialModule } from "./financial/financial.module";
export { FinancialService } from "./financial/financial.service";
export { FinancialOverviewQuery } from "./financial/financial-overview.query";
export type {
  FinancialOverviewQueryInput,
  FinancialOverviewResponse,
  FinancialOverviewAttentionResponse,
} from "./financial/financial-overview.types";
export { FinancialRepository } from "./financial/financial.repository";
export { FinancialStatementSnapshotRepository } from "./financial/financial-statement-snapshot.repository";
export { FinancialStatementSnapshotService } from "./financial/financial-statement-snapshot.service";
export { FinancialRecurrenceGenerationService } from "./financial/financial-recurrence-generation.service";
export type { RecurrenceGenerationResult } from "./financial/financial-recurrence-generation.service";
export type {
  FinancialEntryFilters,
  FinancialRecurrenceFilters,
  PaginatedFinancialEntries,
} from "./financial/interfaces/i-financial.repository";
export type {
  DreLine,
  DreResponse,
  FinancialStatementJson,
} from "./financial/financial-statement.types";

export { SnapshotsModule } from "./snapshots/snapshots.module";
export { SnapshotService } from "./snapshots/snapshot.service";
export { SnapshotRepository } from "./snapshots/snapshot.repository";
export type { ItemCostAggregate } from "./snapshots/interfaces/i-snapshot.repository";
export type { ItemDiagnosticMetric } from "./snapshots/interfaces/i-snapshot.repository";
export type { ItemDiagnosticCatalogRow } from "./items/interfaces/i-item.repository";
export { RevenueAwardAggregateRepository } from "./snapshots/revenue-award-aggregate.repository";
export { RevenueAwardsService } from "./snapshots/revenue-awards.service";
export type {
  MarketplaceRevenueAwardView,
  RefreshRevenueAwardsSummary,
} from "./snapshots/revenue-awards.service";

export { NotificationsModule } from "./notifications/notifications.module";
export { NotificationService } from "./notifications/notification.service";
export { WebPushModule } from "./web-push/web-push.module";
export { WebPushService } from "./web-push/web-push.service";
export { WebPushRepository } from "./web-push/web-push.repository";
export { AdminWebPushService } from "./web-push/admin-web-push.service";
export { ADMIN_WEB_PUSH_SERVICE } from "./web-push/interfaces/i-admin-web-push.service";
export type { IAdminWebPushService } from "./web-push/interfaces/i-admin-web-push.service";
export {
  AUTOMATIC_WEB_PUSH_TYPES,
  MANUAL_WEB_PUSH_TYPE,
  WEB_PUSH_DISPATCH_REQUEST_CHANNEL,
  shouldCreateWebPushDispatch,
} from "./web-push/web-push.types";
export type {
  AdminWebPushUser,
  AdminWebPushUsersPage,
  ManualWebPushInput,
  ManualWebPushResult,
  WebPushInstallationInput,
  WebPushNotificationPayload,
  WebPushPublicConfig,
  WebPushStatus,
  WebPushSubscriptionInput,
} from "./web-push/web-push.types";
export {
  buildWebPushPayload,
  normalizeWebPushActionUrl,
} from "./web-push/web-push-payload";
export { PresenceModule } from "./presence/presence.module";
export { PresenceService } from "./presence/presence.service";
export type {
  ActivePresenceUser,
  PresenceConnection,
  PresenceConnectionInput,
} from "./presence/presence.service";
export { AdminBroadcastModule } from "./notifications/admin-broadcast.module";
export { AdminBroadcastService } from "./notifications/admin-broadcast.service";
export { wrapOrbmetricsEmail } from "./notifications/email-layout.builder";
export type { OrbmetricsEmailLayoutOptions } from "./notifications/email-layout.builder";
export type {
  AdminBroadcastJobPayload,
  AdminBroadcastPreview,
  AdminBroadcastRecipientMode,
  AdminBroadcastSendResult,
  EnqueueAdminBroadcastInput,
  PreviewAdminBroadcastInput,
} from "./notifications/admin-broadcast.types";
export { OperationalEventsModule } from "./operational-events/operational-events.module";
export { OperationalEventsService } from "./operational-events/operational-events.service";
export { SchedulerExecutionsModule } from "./scheduler-executions/scheduler-executions.module";
export { SchedulerExecutionRepository } from "./scheduler-executions/scheduler-execution.repository";
export { SchedulerExecutionService } from "./scheduler-executions/scheduler-execution.service";
export { SchedulerExecutionRunnerService } from "./scheduler-executions/scheduler-execution-runner.service";
export type {
  RunSchedulerExecutionInput,
  SchedulerExecutionOutcome,
} from "./scheduler-executions/scheduler-execution-runner.service";
export { SyncEventsModule } from "./sync-events/sync-events.module";
export { SyncEventRepository } from "./sync-events/sync-event.repository";
export { SyncEventService } from "./sync-events/sync-event.service";
export type { SyncEventAdminFilters } from "./sync-events/sync-event.repository";
export { AuditEventsModule } from "./audit-events/audit-events.module";
export { AuditEventRepository } from "./audit-events/audit-event.repository";
export { AuditEventService } from "./audit-events/audit-event.service";
export { AuditEventDispatcherService } from "./audit-events/audit-event-dispatcher.service";
export {
  assertAuditIntegrityConfiguration,
  signAuditEvent,
  verifyAuditEventIntegrity,
} from "./audit-events/audit-integrity";
export type {
  AuditActor,
  AuditActorType,
  AuditEventAdminFilters,
  AuditEventJobPayload,
  AuditIntegrityStatus,
  AuditOutcome,
  RecordAuditEventInput,
} from "./audit-events/audit-event.types";
export { WorkerObservabilityModule } from "./worker-observability/worker-observability.module";
export { WorkerHeartbeatRepository } from "./worker-observability/worker-heartbeat.repository";
export { WorkerHeartbeatService } from "./worker-observability/worker-heartbeat.service";
export type { WorkerHeartbeatStatus } from "./worker-observability/worker-heartbeat.service";
export { WorkerJobExecutionRepository } from "./worker-observability/worker-job-execution.repository";
export { WorkerJobExecutionService } from "./worker-observability/worker-job-execution.service";
export type { WorkerJobExecutionAdminFilters } from "./worker-observability/worker-job-execution.types";
export { OperationalSyncFailuresModule } from "./operational-sync-failures/operational-sync-failures.module";
export { OperationalSyncFailureRepository } from "./operational-sync-failures/operational-sync-failure.repository";
export { OperationalSyncFailureService } from "./operational-sync-failures/operational-sync-failure.service";
export {
  OPERATIONAL_SYNC_FAILURE_STATUSES,
  OPERATIONAL_SYNC_FAILURE_CLASSIFICATIONS,
} from "./operational-sync-failures/operational-sync-failure.types";
export type {
  OperationalSyncFailureStatus,
  OperationalSyncFailureClassification,
  OperationalSyncFailureAdminFilters,
  UpsertOperationalSyncFailureInput,
} from "./operational-sync-failures/operational-sync-failure.types";
export { SYNC_QUEUES } from "./sync/sync-queue-names";
export type { SyncQueueName } from "./sync/sync-queue-names";
export * from "./sync/shopee-ads-job.contract";
export { SalesDigestModule } from "./sales-digest/sales-digest.module";
export { SalesDigestService } from "./sales-digest/sales-digest.service";
export {
  digestTimeSlotMatches,
  localCalendarDateKey,
  yesterdayLocalDateKey,
  snapshotUtcMidnightFromDayKey,
  localDayUtcBounds,
  shiftCalendarDayKey,
} from "./sales-digest/sales-digest.utils";
export {
  SALES_DIGEST_MORNING_DEFAULT,
  SALES_DIGEST_EVENING_DEFAULT,
  SALES_DIGEST_MORNING_HOUR_MIN,
  SALES_DIGEST_MORNING_HOUR_MAX,
  SALES_DIGEST_EVENING_HOUR_MIN,
  SALES_DIGEST_EVENING_HOUR_MAX,
  formatSalesDigestLocalTime,
  salesDigestMorningHourOptions,
  salesDigestEveningHourOptions,
  isValidSalesDigestMorningLocalTime,
  isValidSalesDigestEveningLocalTime,
  normalizeSalesDigestMorningLocalTime,
  normalizeSalesDigestEveningLocalTime,
} from "./sales-digest/sales-digest-time";
export {
  adsLiveCostCurrentKey,
  adsLiveCostHistoryKey,
  adsLiveCostSourceDateKey,
} from "./sync/ads-live-cost-cache-keys";
export {
  SCHEDULER_DEFINITIONS,
  DIRECT_SCHEDULER_DEFINITIONS,
  OPERATIONAL_SCHEDULER_DEFINITIONS,
  SCHEDULER_CRITICALITIES,
  SALES_DIGEST_DISPATCH_SCHEDULER_NAME,
  getSchedulerDefinition,
} from "./sync/scheduler-definitions";
export type {
  SchedulerCriticality,
  SchedulerDefinition,
} from "./sync/scheduler-definitions";

// ─── RBAC ─────────────────────────────────────────────────────────────────────
export { RolesModule } from "./roles/roles.module";
export { RolesService } from "./roles/roles.service";
export { RoleRepository } from "./roles/role.repository";
export type {
  RolePermissions,
  ScreenPermission,
  ScreenAccess,
  PermissionScreen,
  LegacyPermissionKey,
  PermissionModule,
  PermissionModuleId,
} from "./roles/permissions.types";
export {
  PERMISSION_MODULES,
  PERMISSION_SCREENS,
  LEGACY_PERMISSION_SCREEN_MAP,
  getScreenPermission,
  hasScreenPermission,
  normalizeRolePermissions,
  hasAccess,
} from "./roles/permissions.types";
export { CreateRoleDto } from "./roles/dto/create-role.dto";
export { UpdateRoleDto } from "./roles/dto/update-role.dto";

export { TeamModule } from "./team/team.module";
export { TeamService } from "./team/team.service";
export { MemberRepository } from "./team/member.repository";
export { MemberInviteRepository } from "./team/member-invite.repository";
export { InviteMemberDto } from "./team/dto/invite-member.dto";

// ─── Auth Security ────────────────────────────────────────────────────────────
export { AuthSecurityModule } from "./auth-security/auth-security.module";
export { AuthChallengeRepository } from "./auth-security/auth-challenge.repository";
export { AuthChallengeService } from "./auth-security/auth-challenge.service";
export { TrustedDeviceRepository } from "./auth-security/trusted-device.repository";
export { TrustedDeviceService } from "./auth-security/trusted-device.service";
export { GeoIpService } from "./auth-security/geo-ip.service";
export type {
  GeoIpResult,
  IGeoIpService,
} from "./auth-security/interfaces/i-geo-ip.service";
export type { IAuthChallengeService } from "./auth-security/interfaces/i-auth-challenge.service";
export type {
  ITrustedDeviceService,
  TrustEvaluationResult,
  GeoContext,
} from "./auth-security/interfaces/i-trusted-device.service";

export { StorageModule } from "./storage/storage.module";
export type { IStorageService } from "./storage/interfaces/i-storage.service";
export type { StorageFileResult } from "./storage/interfaces/i-storage.service";
export { STORAGE_SERVICE } from "./storage/interfaces/i-storage.service";

export { SupportModule } from "./support/support.module";
export { SupportService } from "./support/support.service";
export { SupportRepository } from "./support/support.repository";
export { SUPPORT_SERVICE } from "./support/interfaces/i-support.service";
export type { ISupportService } from "./support/interfaces/i-support.service";
export { CreateTicketDto } from "./support/dto/create-ticket.dto";
export { CreateSupportMessageDto } from "./support/dto/create-message.dto";
export { AdminReplyDto } from "./support/dto/admin-reply.dto";
export { UnlockChatDto } from "./support/dto/unlock-chat.dto";
export { UpdateTicketStatusDto } from "./support/dto/update-ticket-status.dto";
export { ListTicketsAdminDto } from "./support/dto/list-tickets-admin.dto";
export type {
  SupportTicketWithRelations,
  PollTicketResult,
  StatusCounts,
} from "./support/interfaces/i-support.repository";

export { PromotionsModule } from "./promotions/promotions.module";
export { PromotionsService } from "./promotions/promotions.service";
export { PromotionsRepository } from "./promotions/promotions.repository";
export { PromotionMutationRepository } from "./promotions/promotion-mutation.repository";
export { PromotionMutationQueryService } from "./promotions/promotion-mutation-query.service";
export { presentPromotionMutationFailure } from "./promotions/promotion-mutation-failure.presenter";
export { PromotionAttributionRepository } from "./promotions/promotion-attribution.repository";
export { PromotionAttributionService } from "./promotions/promotion-attribution.service";
export { PROMOTION_ATTRIBUTION_COUNTED_STATUSES } from "./promotions/promotion-attribution.repository";
export type {
  PromotionPerformanceResult,
  PromotionPerformanceSummary,
  PromotionPerformancePoint,
  PromotionTopProduct,
} from "./promotions/promotion-attribution.repository";
export type { PromotionMutationRequestWithItems } from "./promotions/promotion-mutation.repository";
export type { IPromotionMutationQueryService } from "./promotions/interfaces/i-promotion-mutation-query.service";
export { PROMOTION_MUTATION_JOB_NAME } from "./promotions/promotion-mutation.types";
export {
  ML_MINIMUM_PROMOTION_DISCOUNT_PERCENT,
  calculatePromotionDiscountPercent,
  getMaximumDealPriceForMinimumPromotionDiscount,
  validateMinimumPromotionDiscount,
} from "./promotions/promotion-discount-rules";
export type {
  EnqueuedPromotionMutation,
  EnqueuePromotionMutationInput,
  PromotionMutationComposerConfig,
  PromotionMutationItemPayload,
  PromotionMutationJobData,
  PromotionMutationOperationValue,
  PromotionMutationStatusValue,
  PromotionMutationItemStatusValue,
  PromotionMutationItemOutcomeValue,
  PromotionMutationFailureStageValue,
  PromotionMutationRecommendedAction,
  PromotionMutationFailureView,
  PromotionMutationAccountView,
  PromotionMutationProgressView,
  PromotionMutationSummaryView,
  PromotionMutationListView,
  PromotionMutationItemView,
  PromotionMutationDetailView,
  PromotionMutationDetailQuery,
} from "./promotions/promotion-mutation.types";
export type {
  IPromotionsService,
  PromotionRecord,
  PromotionsListResult,
  PromotionsSyncFailure,
  PromotionsSyncResult,
  PromotionItemFinancialEstimateFields,
  PromotionItemFinancialEstimateSource,
  PromotionPriceMode,
  PromotionItemEnriched,
  PromotionSellerCampaignParticipation,
  PromotionCatalogItem,
  PromotionListingPriceState,
  PromotionWithItems,
  CreateCampaignInput,
  UpdateCampaignInput,
  AddPromotionItemInput,
  UpdatePromotionItemInput,
  DuplicateCampaignInput,
} from "./promotions/interfaces/i-promotions.service";
export type {
  IPromotionsRepository,
  PromotionWithItemsRecord,
  UpsertPromotionInput,
  UpsertPromotionItemInput,
} from "./promotions/interfaces/i-promotions.repository";

export {
  startPosthogOtelLogs,
  shutdownPosthogOtelLogs,
  emitPosthogLog,
} from "./observability/posthog-otel-logs";
export { ObservabilityModule } from "./observability/observability.module";
export { runtimeInstanceId } from "./observability/runtime-instance";
export { StructuredLoggerService } from "./observability/structured-logger.service";
export {
  sanitizeObservabilityText,
  toSanitizedJson,
} from "./observability/observability-sanitizer";
export { POSTHOG_API_EVENTS } from "./observability/posthog-events";

export * from "./integrations/base/marketplace-ads.interface";
export { ShopeeAdsIntegration } from "./integrations/shopee/shopee-ads.integration";
export { ShopeeAdsApiService } from "./integrations/shopee/shopee-ads-api.service";
export { ShopeeAdsOAuthService } from "./integrations/shopee/shopee-ads-oauth.service";
export { ShopeeAdsRateLimiter } from "./integrations/shopee/shopee-ads-rate-limiter";
export { ShopeeAdsRateLimitError } from "./integrations/shopee/errors/shopee-ads-rate-limit.error";
export {
  getInvalidShopeeProductCampaignIds,
  ShopeeAdsApiError,
  ShopeeAdsAuthenticationError,
} from "./integrations/shopee/errors/shopee-ads-api.error";
export * from "./marketplace-ads-connections/interfaces/i-marketplace-ads-connection.repository";
export * from "./marketplace-ads-connections/interfaces/i-marketplace-ads-connection.service";
export { MarketplaceAdsConnectionRepository } from "./marketplace-ads-connections/marketplace-ads-connection.repository";
export {
  MarketplaceAdsConnectionService,
  MarketplaceAdsShopMismatchError,
} from "./marketplace-ads-connections/marketplace-ads-connection.service";
export { MarketplaceAdsConnectionsModule } from "./marketplace-ads-connections/marketplace-ads-connections.module";

export * from "./meta-conversions/meta-conversions.types";
export * from "./meta-conversions/meta-conversions.repository";
export * from "./meta-conversions/meta-conversions.service";
export * from "./meta-conversions/meta-conversions.module";

export { CustomerMcpModule } from "./customer-mcp/customer-mcp.module";
export { McpAuditService } from "./customer-mcp/services/mcp-audit.service";
export {
  MCP_CONNECTION_SERVICE,
  type IMcpConnectionService,
  type CreateMcpConnectionInput,
  type McpConnectionView,
  type McpOverview,
} from "./customer-mcp/interfaces/i-mcp-connection.service";
export type { McpManagementPrincipal } from "./customer-mcp/interfaces/mcp-access.types";
export { AdsAnalyticsModule } from "./ads-analytics/ads-analytics.module";
export { DashboardAnalyticsModule } from "./dashboard-analytics/dashboard-analytics.module";
export {
  MCP_TOOL_SERVICE,
  McpToolError,
  type IMcpToolService,
  type McpAdmission,
  type McpToolArgsMap,
  type McpToolOutput,
} from "./customer-mcp/interfaces/mcp-tool.types";
export { McpAuthorizationError } from "./customer-mcp/interfaces/i-mcp-authorization.service";
export { MCP_TOOL_CATALOG, MCP_TOOL_NAMES, MCP_FRESHNESS_DISCLAIMER, type McpToolName } from "./customer-mcp/helpers/mcp-tool-catalog";
