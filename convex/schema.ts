import { guidedSnapshot, requestFactUse } from "./lib/guidedIntake";
import { companyService, serviceSnapshot } from "./lib/companyServices";
import { recurringProposalQuote } from "./lib/proposalWorkspaceModel";
import { billingIntention } from "./lib/recurringFinancialContract";
import { recurringFinancialTables, recurringJobSource, recurringInvoiceSource } from "./lib/recurringFinancialModel";
import { acceptedServiceSnapshot, activationIntent, activationResult } from "./lib/proposalActivationModel";
import { privateMediaTables, privatePhoto } from "./lib/walkthroughMediaModel";
import { estimateManagedLine, transferReceipt } from "./lib/estimateProposalTransfer";
import { estimateAddOnSelection, quoteBreakdown } from "./lib/estimateAddOns";
import { qualityTables, formalInspection, qualitySummary } from "./lib/qualityInspectionModel";
import {exceptionTables} from "./lib/taskExceptionModel";
import {collaborationTables,completionConfirmation} from "./lib/collaborationModel";
import { periodicTables } from "./lib/periodicModel";
import { residentialTables } from "./lib/residentialRecurrenceModel";
import { periodicSectionContext } from "./lib/periodicModel";
import { checklistTables } from "./lib/checklistDefinitionModel";
import { referenceTables, referencePhotoIds } from "./lib/referencePhotoModel";
import { executionRequirementsTables } from "./lib/executionRequirementsModel";
import {testimonialSelection} from "./lib/testimonialSelection";
import { displayFields } from "./lib/testimonialDisplayModel";
import { invitationTables } from "./lib/reviewInvitationModel";
import { requestTables } from "./lib/reviewRequestModel";
import { feedbackSource } from "./lib/feedbackModel";
import { feedbackConsentFields } from "./lib/feedbackConsent";
import { executionAdmission } from "./lib/subscriptionOperationModel";
import { legalTables, checkoutLegalReferences } from "./lib/legalModel";
import { miniSiteTemplateValidator } from "./lib/miniSiteTemplateValidator";
import { lifecycleTables } from "./lib/subscriptionLifecycleModel";
import { subscriptionReliabilityFields, subscriptionReliabilityTables } from "./lib/subscriptionReliabilityModel";
import { recoveryCompanyFields, recoveryTables } from "./lib/subscriptionRecoveryModel";
import { billingSnapshot, noticeKind, noticeStatus, lifecycleSignal } from "./lib/subscriptionNoticeModel";
import { miniSiteAppearanceValidator } from "./lib/miniSiteAppearance";
import { adminPresenceTables } from "./lib/adminPresenceSchema";
import { clientSchedulingEventFields } from "./lib/clientSchedulingEventModel";
import { jobScheduleChange } from "./lib/jobScheduleModel";
import { defineSchema, defineTable } from "convex/server";
import { workerDeclineReviewFields } from "./lib/workerDeclineReviewModel";
import { executionEvidence } from "./lib/performedWorkers";
import { operationalEmailEvent, deliveryState, errorCategory, attemptSummary } from "./lib/operationalEmailModel";
import { outgoingTables } from "./lib/outgoingSchema";
import { ownerOnboardingPreferences } from "./lib/ownerOnboarding";
import { miniSiteSectionsValidator } from "./lib/miniSiteSections";
import { micrositeResources, pdfJobStatus, pdfDiagnostics, publicDesignation } from "./lib/micrositeResourcesModel";
import { miniSitePresentationValidator } from "./lib/miniSitePresentation";
import { mediaMime, mediaPurpose, mediaState, micrositeMediaConfig } from "./lib/micrositeMediaModel";
import { v } from "convex/values";
import { calendarClassification, calendarEventMetadata } from "./lib/calendarClassification";
import { bedroomsValidator } from "./lib/propertyBedrooms";
import { proposalIssueContentValidator, proposalPresentationValidator } from "./lib/proposalIssueContent";
import { estimateBaseValidator, estimateOverrideValidator } from "./lib/smartEstimatePricing";
import { serviceContext } from "./lib/estimatingWorkspaceModel";
import { serviceType } from "./lib/walkthroughTypes";
import { privateDraftFields } from "./lib/estimateDraftModel";
import { proposalAddOnLineValidator } from "./lib/proposalAddOnLineItems";
import { serviceAgreementIssueContentValidator } from "./lib/serviceAgreementIssuedContent";
import {
  securityEventTypeValidator,
  securityMetadataValidator,
  securityOutcomeValidator,
  securityPrincipalTypeValidator,
} from "./lib/securityEvents";

export default defineSchema({
  ...recurringFinancialTables,
  ...privateMediaTables,
  ...collaborationTables,
  ...exceptionTables,
  ...periodicTables,
  ...residentialTables,
  ...checklistTables,
  ...referenceTables,
  ...executionRequirementsTables,
  ...requestTables,
  ...invitationTables,
  ...legalTables,
  ...lifecycleTables,
  ...subscriptionReliabilityTables,
  ...recoveryTables,
  ...adminPresenceTables,
  ...outgoingTables,
  founderNotifications: defineTable({
    key: v.string(), kind: v.union(v.literal("signup"), v.literal("access"), v.literal("paid"), v.literal("assessment"), v.literal("giveaway"), v.literal("cancellation_requested"), v.literal("subscription_ended"), v.literal("cancellation_reversed"), v.literal("reactivated"), v.literal("cancellation_feedback")),
    details: v.record(v.string(), v.string()), createdAt: v.number(),
    state: v.union(v.literal("pending"), v.literal("sending"), v.literal("accepted"), v.literal("failed"), v.literal("unknown"), v.literal("skipped")),
    claimedAt: v.optional(v.number()), providerMessageId: v.optional(v.string()),
  }).index("by_key", ["key"]).index("by_state", ["state"]),
  founderPaymentChecks: defineTable({
    customerId: v.string(), subscriptionId: v.string(), invoiceId: v.string(), eventId: v.string(),
    attempts: v.number(), dueAt: v.number(), state: v.union(v.literal("pending"), v.literal("done"), v.literal("failed")),
  }).index("by_invoice", ["invoiceId"]).index("by_state_due", ["state", "dueAt"]),
  founderBillingFacts: defineTable({
    customerId: v.string(), subscriptionId: v.string(),
    access: v.optional(v.record(v.string(), v.string())),
    payment: v.optional(v.record(v.string(), v.string())),
  }).index("by_customer_subscription", ["customerId", "subscriptionId"]),
  subscriptionCheckoutConsents: defineTable({
    legalReferences: v.optional(checkoutLegalReferences),
    stripeCheckoutSessionId: v.string(), stripeCustomerId: v.string(), stripeSubscriptionId: v.string(),
    termsVersion: v.string(), disclosure: v.string(), consentText: v.string(),
    stripeEventId: v.string(), completedEventAt: v.number(), recordedAt: v.number(),
  }).index("by_session", ["stripeCheckoutSessionId"]).index("by_subscription", ["stripeSubscriptionId"]),
  subscriptionNoticeAccounts: defineTable({
    companyId: v.optional(v.id("companies")), snapshot: billingSnapshot, fingerprint: v.string(), updatedAt: v.number(),
  }).index("by_subscription", ["snapshot.subscriptionId"]).index("by_companyId", ["companyId"]),
  subscriptionNotices: defineTable({
    accountId: v.id("subscriptionNoticeAccounts"), eventKey: v.string(), kind: noticeKind,
    targetAt: v.number(), dueAt: v.number(), expiresAt: v.number(), status: noticeStatus,
    fingerprint: v.string(), attempts: v.number(), firstAttemptAt: v.optional(v.number()),
    leaseUntil: v.optional(v.number()), providerId: v.optional(v.string()), signal: v.optional(lifecycleSignal), deliveryFingerprint: v.optional(v.string()), updatedAt: v.number(),
  }).index("by_key", ["eventKey"]).index("by_account", ["accountId"])
    .index("by_status_due", ["status", "dueAt"]).index("by_status_lease", ["status", "leaseUntil"]),
  assessmentDefinitions: defineTable({
    key: v.string(),
    definitionVersion: v.number(),
    schemaVersion: v.number(),
    scoringVersion: v.optional(v.number()),
    reportContentVersion: v.optional(v.number()),
    benchmarkCompatibilityKey: v.string(),
    status: v.union(
      v.literal("draft"),
      v.literal("published"),
      v.literal("retired"),
    ),
    sections: v.array(
      v.object({
        key: v.string(),
        titleKey: v.string(),
        introKey: v.string(),
        order: v.number(),
        scoringWeight: v.optional(v.number()),
      }),
    ),
    questions: v.array(
      v.object({
        key: v.string(),
        sectionKey: v.string(),
        categoryKey: v.string(),
        promptKey: v.string(),
        helpKey: v.optional(v.string()),
        kind: v.union(
          v.literal("single"),
          v.literal("multi"),
          v.literal("text"),
        ),
        required: v.boolean(),
        qualitative: v.boolean(),
        order: v.number(),
        maxSelections: v.optional(v.number()),
        maxLength: v.optional(v.number()),
        options: v.optional(
          v.array(v.object({ value: v.string(), labelKey: v.string() })),
        ),
        applicability: v.optional(
          v.object({
            questionKey: v.string(),
            operator: v.union(
              v.literal("equals"),
              v.literal("not_equals"),
              v.literal("includes"),
            ),
            value: v.string(),
          }),
        ),
        futureScoreKey: v.optional(v.string()),
        futureConfidenceKey: v.optional(v.string()),
        futureRoadmapDomains: v.optional(v.array(v.string())),
        benchmarkDimensionKey: v.optional(v.string()),
        futureAchievementKeys: v.optional(v.array(v.string())),
        scoring: v.optional(
          v.object({
            weight: v.number(),
            optionValues: v.record(v.string(), v.union(v.number(), v.null())),
            reverseScored: v.optional(v.boolean()),
            uncertainValues: v.optional(v.array(v.string())),
          }),
        ),
      }),
    ),
    futureMaturityKeys: v.array(v.string()),
    futureRoadmapDomainKeys: v.array(v.string()),
    createdAt: v.number(),
    createdBy: v.string(),
    publishedAt: v.optional(v.number()),
    retiredAt: v.optional(v.number()),
  })
    .index("by_key_version", ["key", "definitionVersion"])
    .index("by_key_status", ["key", "status"]),

  assessmentAttempts: defineTable({
    giveawayOutcome: v.optional(v.union(v.literal("qualified"), v.literal("duplicate"), v.literal("outside_period"))),
    definitionId: v.id("assessmentDefinitions"),
    definitionVersion: v.number(),
    scoringVersion: v.optional(v.number()),
    reportContentVersion: v.optional(v.number()),
    benchmarkCompatibilityKey: v.string(),
    status: v.union(
      v.literal("in_progress"),
      v.literal("completed"),
      v.literal("abandoned"),
      v.literal("deleted"),
    ),
    audience: v.literal("public"),
    responseLanguage: v.union(v.literal("en"), v.literal("es")),
    capabilityHash: v.string(),
    browserKeyHash: v.string(),
    startedAt: v.number(),
    lastActivityAt: v.number(),
    completedAt: v.optional(v.number()),
    expiresAt: v.number(),
    sourceSnapshot: v.optional(
      v.object({
        referrer: v.optional(v.string()),
        utmSource: v.optional(v.string()),
        utmMedium: v.optional(v.string()),
        utmCampaign: v.optional(v.string()),
      }),
    ),
    requiredApplicableCount: v.optional(v.number()),
    requiredAnsweredCount: v.optional(v.number()),
    optionalAnsweredCount: v.optional(v.number()),
    benchmarkDimensions: v.optional(
      v.array(v.object({ key: v.string(), value: v.string() })),
    ),
    benchmarkEligible: v.optional(v.boolean()),
    benchmarkExclusionReasons: v.optional(v.array(v.string())),
    confidenceResult: v.optional(
      v.object({
        level: v.union(
          v.literal("high"),
          v.literal("moderate"),
          v.literal("limited"),
        ),
        coverageScore: v.number(),
        reasonKeys: v.array(v.string()),
        categoryCoverage: v.array(
          v.object({ categoryKey: v.string(), coverageScore: v.number() }),
        ),
      }),
    ),
    completionSnapshot: v.optional(
      v.object({
        definitionId: v.id("assessmentDefinitions"),
        definitionVersion: v.number(),
        scoringVersion: v.number(),
        benchmarkCompatibilityKey: v.string(),
        completedAt: v.number(),
        operationsScore: v.number(),
        maturityKey: v.string(),
        confidenceKey: v.union(
          v.literal("high"),
          v.literal("moderate"),
          v.literal("limited"),
        ),
        confidenceMetadata: v.object({
          coverageScore: v.number(),
          reasonKeys: v.array(v.string()),
          categoryCoverage: v.array(
            v.object({ categoryKey: v.string(), coverageScore: v.number() }),
          ),
          uncertainResponseCount: v.number(),
          thinSectionKeys: v.array(v.string()),
          contradictoryPatternCount: v.number(),
        }),
        sectionResults: v.array(
          v.object({
            sectionKey: v.string(),
            score: v.number(),
            applicableWeight: v.number(),
            questionsConsidered: v.array(v.string()),
            responsesConsidered: v.array(v.string()),
            positiveEvidenceIds: v.array(v.string()),
            opportunityEvidenceIds: v.array(v.string()),
            roadmapCompatibilityKeys: v.array(v.string()),
          }),
        ),
        applicableSectionIds: v.array(v.string()),
        applicableQuestionCount: v.number(),
        answeredScoredQuestionCount: v.number(),
        evidenceIds: v.array(v.string()),
        branchContext: v.object({
          teamSize: v.optional(v.string()),
          soloOperator: v.boolean(),
        }),
      }),
    ),
    reportSnapshot: v.optional(
      v.object({
        scoringVersion: v.number(),
        reportContentVersion: v.number(),
        generatedAt: v.number(),
        payload: v.any(),
      }),
    ),
    roadmapSnapshot: v.optional(
      v.object({
        roadmapVersion: v.number(),
        generatedAt: v.number(),
        payload: v.any(),
      }),
    ),
    consentVersion: v.optional(v.string()),
    researchEligible: v.optional(v.boolean()),
    deletedAt: v.optional(v.number()),
    anonymizedAt: v.optional(v.number()),
  })
    .index("by_capabilityHash", ["capabilityHash"])
    .index("by_status_lastActivityAt", ["status", "lastActivityAt"])
    .index("by_expiresAt", ["expiresAt"]),

  assessmentResponses: defineTable({
    attemptId: v.id("assessmentAttempts"),
    questionKey: v.string(),
    sectionKey: v.string(),
    categoryKey: v.string(),
    responseKind: v.union(
      v.literal("single"),
      v.literal("multi"),
      v.literal("qualitative"),
    ),
    answerValue: v.optional(v.string()),
    answerValues: v.optional(v.array(v.string())),
    qualitativeText: v.optional(v.string()),
    answeredAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_attemptId_questionKey", ["attemptId", "questionKey"])
    .index("by_attemptId", ["attemptId"]),

  giveawayEntries: defineTable({
    campaignId: v.string(),
    // Optional for backwards compatibility; existing V1 rows are assessment entries.
    entryMethod: v.optional(v.union(v.literal("assessment"), v.literal("alternate"))),
    attemptId: v.optional(v.id("assessmentAttempts")),
    firstName: v.optional(v.string()),
    lastName: v.optional(v.string()),
    normalizedEmail: v.string(),
    originalEmail: v.string(),
    qualifiedAt: v.number(),
    status: v.literal("qualified"),
    rulesVersion: v.string(),
    eligibilityConfirmedAt: v.number(),
    rulesAcknowledgedAt: v.optional(v.number()),
    marketingConsent: v.boolean(),
    marketingConsentAt: v.optional(v.number()),
    consentVersion: v.optional(v.string()),
  }).index("by_campaign_email", ["campaignId", "normalizedEmail"]),

  assessmentProspects: defineTable({
    attemptId: v.id("assessmentAttempts"),
    normalizedEmail: v.string(),
    firstName: v.optional(v.string()),
    businessName: v.optional(v.string()),
    preferredLanguage: v.union(v.literal("en"), v.literal("es")),
    deliveryAuthorizedAt: v.number(),
    marketingConsent: v.boolean(),
    marketingConsentAt: v.optional(v.number()),
    consentVersion: v.optional(v.string()),
    scrubInterest: v.union(
      v.literal("interested"),
      v.literal("not_now"),
      v.literal("unspecified"),
    ),
    scrubInterestAt: v.optional(v.number()),
    deliveryStatus: v.union(
      v.literal("pending"),
      v.literal("delivered"),
      v.literal("failed"),
    ),
    reportVersion: v.number(),
    roadmapVersion: v.number(),
    source: v.literal("assessment_report"),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_attemptId", ["attemptId"])
    .index("by_email", ["normalizedEmail"]),

  assessmentReportTokens: defineTable({
    attemptId: v.id("assessmentAttempts"),
    prospectId: v.id("assessmentProspects"),
    tokenHash: v.string(),
    scope: v.literal("assessment_report_read"),
    createdAt: v.number(),
    expiresAt: v.number(),
    revokedAt: v.optional(v.number()),
    openedAt: v.optional(v.number()),
  })
    .index("by_tokenHash", ["tokenHash"])
    .index("by_attemptId", ["attemptId"]),

  assessmentEvents: defineTable({
    attemptId: v.optional(v.id("assessmentAttempts")),
    eventKey: v.string(),
    deduplicationKey: v.string(),
    language: v.union(v.literal("en"), v.literal("es")),
    metadata: v.optional(
      v.object({
        campaignId: v.optional(v.string()),
        definitionVersion: v.optional(v.number()),
        scoringVersion: v.optional(v.number()),
        reportVersion: v.optional(v.number()),
        roadmapVersion: v.optional(v.number()),
        maturityKey: v.optional(v.string()),
        confidenceKey: v.optional(v.string()),
        branchType: v.optional(v.string()),
        scoreBand: v.optional(v.string()),
        deviceCategory: v.optional(
          v.union(v.literal("mobile"), v.literal("desktop")),
        ),
        sectionKey: v.optional(v.string()),
        questionKey: v.optional(v.string()),
        sessionId: v.optional(v.string()),
      }),
    ),
    createdAt: v.number(),
  })
    .index("by_deduplicationKey", ["deduplicationKey"])
    .index("by_attemptId", ["attemptId"]),

  companies: defineTable({
    pendingSubscriptionNoticeSignals: v.optional(v.array(lifecycleSignal)),
    ...subscriptionReliabilityFields,
    ...recoveryCompanyFields,
    // Durable ownership marker for the guarded development-only QA fixture.
    qaFixtureKey: v.optional(v.string()),
    name: v.string(),
    timezone: v.string(),
    // Billing
    stripeCustomerId: v.optional(v.string()),
    stripeSubscriptionId: v.optional(v.string()),
    stripePriceId: v.optional(v.string()),
    tier: v.optional(
      v.union(
        v.literal("cleaning_owner"),
        v.literal("str_owner"),
        v.literal("scrub_solo"),
        v.literal("scrub_team"),
        v.literal("scrub_pro"),
      ),
    ),
    subscriptionStatus: v.optional(v.string()),
    currentPeriodEnd: v.optional(v.number()),
    cancelAtPeriodEnd: v.optional(v.boolean()),
    subscriptionCancelAt: v.optional(v.number()),
    subscriptionBecameInactiveAt: v.optional(v.number()),
    // Stripe event ordering guard. Older webhook deliveries must not overwrite
    // state from a newer subscription lifecycle event.
    stripeSubscriptionEventCreatedAt: v.optional(v.number()),
    // Stripe Connect (company-level Express account)
    stripeConnectAccountId: v.optional(v.string()),
    stripeConnectArchitecture: v.optional(v.literal("merchant_direct_v2")),
    stripeConnectModernReady: v.optional(v.boolean()),
    stripeConnectPendingAccountId: v.optional(v.string()),
    stripeConnectFlowId: v.optional(v.id("companyConnectFlows")),
    stripeConnectOnboardedAt: v.optional(v.number()),
    stripeConnectChargesEnabled: v.optional(v.boolean()),
    stripeConnectPayoutsEnabled: v.optional(v.boolean()),
    stripeConnectDetailsSubmitted: v.optional(v.boolean()),
    stripeConnectRequirementsDue: v.optional(v.boolean()),
    stripeConnectDisabledReason: v.optional(v.string()),
    stripeConnectLastSyncAt: v.optional(v.number()),
    stripeConnectStatusObservedAt: v.optional(v.number()),
    // Company profile defaults (feed microsites via fallback)
    companyDisplayName: v.optional(v.string()),
    contactEmail: v.optional(v.string()),
    contactPhone: v.optional(v.string()),
    serviceAreaText: v.optional(v.string()),
    // Client portal - public booking-request link token
    publicRequestToken: v.optional(v.string()),
    // Default manager for new jobs
    defaultManagerId: v.optional(v.id("users")),
  })
    .index("by_qaFixtureKey", ["qaFixtureKey"])
    .searchIndex("search_name", { searchField: "name" })
    .index("by_stripeCustomerId", ["stripeCustomerId"])
    .index("by_stripeConnectAccountId", ["stripeConnectAccountId"])
    .index("by_publicRequestToken", ["publicRequestToken"]),

  companySettings: defineTable({
    companyId: v.id("companies"),
    logoStorageId: v.optional(v.id("_storage")),
    logoUrl: v.optional(v.string()),
    companyName: v.optional(v.string()),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    website: v.optional(v.string()),
    address: v.optional(v.string()),
    licenseNumber: v.optional(v.string()),
    insuranceInformation: v.optional(v.string()),
    primaryColor: v.optional(v.string()),
    secondaryColor: v.optional(v.string()),
    accentColor: v.optional(v.string()),
    emailSignature: v.optional(v.string()),
    documentHeader: v.optional(v.string()),
    documentFooter: v.optional(v.string()),
    defaultFont: v.optional(v.string()),
    defaultDateFormat: v.optional(v.string()),
    defaultCurrency: v.optional(v.string()),
    requirePropertyConditionChecksByDefault: v.optional(v.boolean()),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_companyId", ["companyId"]),

  // Operator-only platform entitlements, deliberately separate from user roles.
  platformAdmins: defineTable({
    userId: v.id("users"),
    active: v.boolean(),
    revision: v.number(),
    updatedAt: v.number(),
  }).index("by_userId", ["userId"]),
  complimentarySubscriptions: defineTable({
    companyId: v.id("companies"),
    active: v.boolean(),
    revision: v.number(),
    updatedAt: v.number(),
  }).index("by_companyId", ["companyId"]),
  platformProvisioningAudit: defineTable({
    kind: v.union(v.literal("admin"), v.literal("billing")),
    targetId: v.string(),
    active: v.boolean(),
    revision: v.number(),
    operator: v.string(),
    approvalReference: v.string(),
    reason: v.string(),
    createdAt: v.number(),
  }),

  users: defineTable({
    ownerOnboarding: v.optional(ownerOnboardingPreferences),
    cleanerInviteEmailSentAt: v.optional(v.number()),
    email: v.string(),
    passwordHash: v.string(),
    name: v.string(),
    companyId: v.optional(v.id("companies")),
    role: v.union(
      v.literal("owner"),
      v.literal("cleaner"),
      v.literal("maintenance"),
      v.literal("manager"),
      v.literal("affiliate"),
    ),
    // Manager permission flags (only meaningful when role === "manager")
    canSeeAllJobs: v.optional(v.boolean()),
    canCreateJobs: v.optional(v.boolean()),
    canAssignCleaners: v.optional(v.boolean()),
    canRequestRework: v.optional(v.boolean()),
    canApproveForms: v.optional(v.boolean()),
    canManageSchedule: v.optional(v.boolean()),
    canResolveRedFlags: v.optional(v.boolean()),
    canManageBusinessConfiguration: v.optional(v.boolean()),
    canManageClients: v.optional(v.boolean()),
    canManageSalesAndCommercial: v.optional(v.boolean()),
    canManageTeam: v.optional(v.boolean()),
    canViewFinancials: v.optional(v.boolean()),
    canManageInvoices: v.optional(v.boolean()),
    canManageDocuments: v.optional(v.boolean()),
    canViewAnalytics: v.optional(v.boolean()),
    status: v.union(
      v.literal("active"),
      v.literal("inactive"),
      v.literal("pending"),
    ),
    inviteToken: v.optional(v.string()),
    inviteTokenHash: v.optional(v.string()),
    inviteTokenExpiry: v.optional(v.float64()),
    invitationStatus: v.optional(
      v.union(
        v.literal("pending"),
        v.literal("accepted"),
        v.literal("revoked"),
      ),
    ),
    invitationSentAt: v.optional(v.float64()),
    invitationAcceptedAt: v.optional(v.float64()),
    invitationRevokedAt: v.optional(v.float64()),

    phone: v.optional(v.string()),
    resetToken: v.optional(v.string()),
    resetTokenExpiry: v.optional(v.number()),
    referralCode: v.optional(v.string()),
    referredByCode: v.optional(v.string()),
    referredByUserId: v.optional(v.id("users")),
    // Stripe Connect (Express onboarding)
    stripeConnectAccountId: v.optional(v.string()),
    stripeConnectOnboardingStatus: v.optional(
      v.union(
        v.literal("not_started"),
        v.literal("in_progress"),
        v.literal("complete"),
      ),
    ),
    stripeConnectPayoutsEnabled: v.optional(v.boolean()),
    stripeConnectDetailsSubmitted: v.optional(v.boolean()),
    stripeConnectRequirementsDue: v.optional(v.string()),
    stripeConnectLastSyncAt: v.optional(v.number()),
    // Affiliate Stripe Connect (may reuse company Connect account)
    affiliateStripeAccountId: v.optional(v.string()),
    affiliateStripeOnboardedAt: v.optional(v.number()),
    // Affiliate invite tracking (who invited this affiliate)
    affiliateInvitedBy: v.optional(v.id("users")),
  })
    .index("by_email", ["email"])
    .index("by_companyId", ["companyId"])
    .index("by_companyId_role", ["companyId", "role"])
    .index("by_companyId_role_status_inviteTokenExpiry", ["companyId", "role", "status", "inviteTokenExpiry"])
    .index("by_companyId_role_status_invitationStatus", ["companyId", "role", "status", "invitationStatus"])
    .index("by_inviteToken", ["inviteToken"])
    .index("by_inviteTokenHash", ["inviteTokenHash"])
    .index("by_resetToken", ["resetToken"])
    .index("by_referralCode", ["referralCode"])
    .index("by_referredByCode", ["referredByCode"]),

  // Security V2 compatibility sessions. The raw token is returned once and
  // never stored; tokenHash is a peppered SHA-256 digest.
  authSessions: defineTable(
    v.union(
      v.object({
        principalType: v.literal("staff"),
        userId: v.id("users"),
        tokenHash: v.string(),
        version: v.literal(1),
        createdAt: v.number(),
        lastUsedAt: v.number(),
        expiresAt: v.number(),
        idleExpiresAt: v.number(),
        revokedAt: v.optional(v.number()),
        revokedReason: v.optional(v.string()),
        deviceLabel: v.optional(v.string()),
      }),
      v.object({
        principalType: v.literal("client"),
        clientUserId: v.id("clientUsers"),
        tokenHash: v.string(),
        version: v.literal(1),
        createdAt: v.number(),
        lastUsedAt: v.number(),
        expiresAt: v.number(),
        idleExpiresAt: v.number(),
        revokedAt: v.optional(v.number()),
        revokedReason: v.optional(v.string()),
        deviceLabel: v.optional(v.string()),
      }),
    ),
  )
    .index("by_tokenHash", ["tokenHash"])
    .index("by_userId", ["userId"])
    .index("by_clientUserId", ["clientUserId"])
    .index("by_expiresAt", ["expiresAt"]),

  securityEvents: defineTable({
    eventType: securityEventTypeValidator,
    principalType: v.optional(securityPrincipalTypeValidator),
    staffUserId: v.optional(v.id("users")),
    clientUserId: v.optional(v.id("clientUsers")),
    companyId: v.optional(v.id("companies")),
    outcome: securityOutcomeValidator,
    metadata: v.optional(securityMetadataValidator),
    createdAt: v.number(),
    expiresAt: v.number(),
    retentionClass: v.union(
      v.literal("security_90d"),
      v.literal("financial_365d"),
    ),
  })
    .index("by_companyId", ["companyId"])
    .index("by_eventType_createdAt", ["eventType", "createdAt"])
    .index("by_expiresAt", ["expiresAt"]),

  workerProfiles: defineTable({
    fastModeEligible: v.optional(v.boolean()),
    companyId: v.id("companies"),
    userId: v.id("users"),
    workerType: v.union(
      v.literal("w2_employee"),
      v.literal("contractor_1099"),
      v.literal("maintenance_contractor"),
      v.literal("vendor"),
    ),
    workerStatus: v.union(
      v.literal("pending"),
      v.literal("active"),
      v.literal("inactive"),
      v.literal("archived"),
    ),
    primaryRole: v.union(
      v.literal("cleaner"),
      v.literal("manager"),
      v.literal("maintenance"),
      v.literal("inspector"),
      v.literal("team_lead"),
    ),
    eligibleRoles: v.array(
      v.union(
        v.literal("cleaner"),
        v.literal("manager"),
        v.literal("maintenance"),
        v.literal("inspector"),
        v.literal("team_lead"),
      ),
    ),
    onboardingStatus: v.union(
      v.literal("not_started"),
      v.literal("in_progress"),
      v.literal("blocked"),
      v.literal("complete"),
      v.literal("waived"),
    ),
    jobEligibilityStatus: v.union(
      v.literal("eligible"),
      v.literal("limited"),
      v.literal("ineligible"),
      v.literal("manual_review"),
    ),
    payProfile: v.optional(
      v.object({
        payType: v.optional(
          v.union(
            v.literal("hourly"),
            v.literal("per_job"),
            v.literal("salary"),
            v.literal("vendor_invoice"),
            v.literal("manual"),
          ),
        ),
        defaultRateCents: v.optional(v.number()),
        currency: v.optional(v.string()),
        stripeConnectEnabled: v.optional(v.boolean()),
        stripeConnectUserFieldSource: v.optional(v.literal("users")),
        outsideAppPaymentNotes: v.optional(v.string()),
        taxDocsHandledOffPlatform: v.optional(v.boolean()),
      }),
    ),
    manualComplianceNotes: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_companyId", ["companyId"])
    .index("by_userId", ["userId"])
    .index("by_companyId_status", ["companyId", "workerStatus"])
    .index("by_companyId_workerType", ["companyId", "workerType"]),

  workerDocuments: defineTable({
    companyId: v.id("companies"),
    workerProfileId: v.id("workerProfiles"),
    userId: v.id("users"),
    documentType: v.union(
      v.literal("contractor_agreement"),
      v.literal("employee_handbook_ack"),
      v.literal("w9_record"),
      v.literal("insurance_record"),
      v.literal("background_check_record"),
      v.literal("training_record"),
      v.literal("policy_ack"),
      v.literal("other"),
    ),
    status: v.union(
      v.literal("not_started"),
      v.literal("requested"),
      v.literal("received"),
      v.literal("reviewed"),
      v.literal("expired"),
      v.literal("waived"),
    ),
    required: v.boolean(),
    handledOffPlatform: v.boolean(),
    expiresAt: v.optional(v.number()),
    reviewedAt: v.optional(v.number()),
    reviewedByUserId: v.optional(v.id("users")),
    notes: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_companyId", ["companyId"])
    .index("by_workerProfileId", ["workerProfileId"])
    .index("by_userId", ["userId"])
    .index("by_workerProfileId_documentType", [
      "workerProfileId",
      "documentType",
    ]),

  workerOnboardingItems: defineTable({
    companyId: v.id("companies"),
    workerProfileId: v.id("workerProfiles"),
    userId: v.id("users"),
    itemKey: v.string(),
    title: v.string(),
    status: v.union(
      v.literal("not_started"),
      v.literal("in_progress"),
      v.literal("complete"),
      v.literal("blocked"),
      v.literal("waived"),
    ),
    required: v.boolean(),
    completedAt: v.optional(v.number()),
    completedByUserId: v.optional(v.id("users")),
    notes: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_companyId", ["companyId"])
    .index("by_workerProfileId", ["workerProfileId"])
    .index("by_userId", ["userId"])
    .index("by_workerProfileId_itemKey", ["workerProfileId", "itemKey"]),

  companyOnboardingDocuments: defineTable({
    companyId: v.id("companies"),
    documentKey: v.string(),
    title: v.string(),
    description: v.optional(v.string()),
    storageId: v.optional(v.id("_storage")),
    required: v.boolean(),
    roleVisibility: v.union(
      v.literal("cleaner"),
      v.literal("maintenance"),
      v.literal("both"),
    ),
    status: v.union(v.literal("active"), v.literal("inactive")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_companyId", ["companyId"])
    .index("by_companyId_documentKey", ["companyId", "documentKey"]),

  companyResources: defineTable({
    companyId: v.id("companies"),
    title: v.string(),
    description: v.optional(v.string()),
    storageId: v.id("_storage"),
    originalFileName: v.string(),
    mimeType: v.union(v.literal("application/pdf"), v.literal("image/jpeg"), v.literal("image/png"), v.literal("image/webp")),
    sizeBytes: v.number(),
    status: v.union(v.literal("active"), v.literal("archived")),
    createdAt: v.number(),
    updatedAt: v.number(),
    createdByUserId: v.id("users"),
    updatedByUserId: v.id("users"),
    lastUploadRequestId: v.string(),
    publicDesignation: v.optional(publicDesignation),
    publicPdfCandidate: v.optional(publicDesignation),
  })
    .index("by_company_status_updated", ["companyId", "status", "updatedAt"])
    .index("by_company_upload_request", ["companyId", "lastUploadRequestId"])
    .index("by_storageId", ["storageId"]),

  attachmentUploadIntents: defineTable({
    companyId: v.id("companies"),
    userId: v.id("users"),
    targetKey: v.string(),
    nonce: v.string(),
    mimeType: v.string(),
    status: v.union(v.literal("pending"), v.literal("attached")),
    storageId: v.optional(v.id("_storage")),
    createdAt: v.number(),
    expiresAt: v.number(),
  }).index("by_storageId", ["storageId"]),

  resourceUploadIntents: defineTable({
    companyId: v.id("companies"),
    userId: v.id("users"),
    requestId: v.string(),
    resourceId: v.optional(v.id("companyResources")),
    expectedStorageId: v.optional(v.id("_storage")),
    title: v.string(),
    description: v.optional(v.string()),
    originalFileName: v.string(),
    declaredMimeType: v.string(),
    nonce: v.string(),
    candidateStorageId: v.optional(v.id("_storage")),
    status: v.union(v.literal("pending"), v.literal("completed"), v.literal("cancelled")),
    completedResourceId: v.optional(v.id("companyResources")),
    createdAt: v.number(),
    expiresAt: v.number(),
  })
    .index("by_user_request", ["userId", "requestId"])
    .index("by_status_expiry", ["status", "expiresAt"])
    .index("by_resourceId", ["resourceId"])
    .index("by_completedResourceId", ["completedResourceId"]),

  clientResourceAssignments: defineTable({
    companyId: v.id("companies"),
    clientRelationshipId: v.id("clientRelationships"),
    resourceId: v.id("companyResources"),
    assignedAt: v.number(),
    assignedByUserId: v.id("users"),
  })
    .index("by_company_relationship_resource", ["companyId", "clientRelationshipId", "resourceId"])
    .index("by_company_resource_relationship", ["companyId", "resourceId", "clientRelationshipId"]),

  clientUsers: defineTable({
    email: v.string(),
    passwordHash: v.optional(v.string()),
    displayName: v.string(),
    phone: v.optional(v.string()),
    language: v.optional(v.string()),
    status: v.union(
      v.literal("active"),
      v.literal("disabled"),
      v.literal("pending"),
    ),
    inviteTokenHash: v.optional(v.string()),
    inviteTokenExpiry: v.optional(v.number()),
    resetToken: v.optional(v.string()),
    resetTokenExpiry: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_email", ["email"])
    .index("by_resetToken", ["resetToken"])
    .index("by_status", ["status"]),

  clientRelationships: defineTable({
    invoiceRecipientRevision: v.optional(v.number()),
    companyId: v.id("companies"),
    clientUserId: v.optional(v.id("clientUsers")),
    displayName: v.string(),
    clientType: v.union(
      v.literal("residential"),
      v.literal("commercial"),
      v.literal("str"),
      v.literal("property_manager"),
      v.literal("marketplace"),
    ),
    businessName: v.optional(v.string()),
    primaryContactName: v.optional(v.string()),
    email: v.optional(v.string()),
    phone: v.optional(v.string()),
    notes: v.optional(v.string()),
    pendingInviteClientUserId: v.optional(v.id("clientUsers")),
    inviteTokenHash: v.optional(v.string()),
    inviteTokenExpiry: v.optional(v.number()),
    inviteSentAt: v.optional(v.number()),
    status: v.union(
      v.literal("active"),
      v.literal("inactive"),
      v.literal("archived"),
    ),
    sourceClientRequestId: v.optional(v.id("clientRequests")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_companyId", ["companyId"])
    .index("by_clientUserId", ["clientUserId"])
    .index("by_inviteTokenHash", ["inviteTokenHash"])
    .index("by_companyId_status", ["companyId", "status"])
    .index("by_companyId_email", ["companyId", "email"]),

  teams: defineTable({
    companyId: v.id("companies"),
    name: v.string(),
    description: v.optional(v.string()),
    active: v.boolean(),
    createdBy: v.id("users"),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_companyId", ["companyId"])
    .index("by_companyId_active", ["companyId", "active"]),

  teamMembers: defineTable({
    teamId: v.id("teams"),
    companyId: v.id("companies"),
    userId: v.id("users"),
    role: v.union(v.literal("lead"), v.literal("member")),
    active: v.boolean(),
    addedAt: v.number(),
    removedAt: v.optional(v.number()),
  })
    .index("by_teamId", ["teamId"])
    .index("by_companyId", ["companyId"])
    .index("by_userId", ["userId"])
    .index("by_userId_active", ["userId", "active"])
    .index("by_teamId_userId", ["teamId", "userId"])
    .index("by_teamId_active", ["teamId", "active"]),

  properties: defineTable({
    companyId: v.id("companies"),
    managementStatus: v.optional(v.union(v.literal("managed"), v.literal("unmanaged"))),
    contactName: v.optional(v.string()),
    contactPhone: v.optional(v.string()),
    contactEmail: v.optional(v.string()),
    clientRelationshipId: v.optional(v.id("clientRelationships")),
    name: v.string(),
    type: v.union(
      v.literal("residential"),
      v.literal("commercial"),
      v.literal("vacation_rental"),
      v.literal("office"),
    ),
    address: v.string(),
    accessInstructions: v.optional(v.string()),
    amenities: v.array(v.string()),
    // Structured inventory counts for supply tracking
    towelCount: v.optional(v.number()),
    sheetSets: v.optional(v.number()),
    pillowCount: v.optional(v.number()),
    linenTypes: v.optional(v.array(v.string())),
    supplies: v.optional(v.array(v.string())),
    beds: v.optional(v.number()),
    bedrooms: v.optional(bedroomsValidator),
    baths: v.optional(v.number()),
    linenCount: v.optional(v.number()),
    hasStandaloneTub: v.optional(v.boolean()),
    showerGlassDoorCount: v.optional(v.number()),
    maintenanceNotes: v.optional(v.string()),
    ownerNotes: v.optional(v.string()),
    // Expanded property fields (SCRUB expansion)
    squareFootage: v.optional(v.number()),
    trashCanCount: v.optional(v.number()),
    restroomCount: v.optional(v.number()),
    active: v.boolean(),
    // Property Inventory (Sprint 2)
    inventoryItems: v.optional(
      v.array(
        v.object({
          name: v.string(),
          category: v.string(),
          parLevel: v.number(),
          required: v.boolean(),
          currentQty: v.optional(v.number()),
          lastCheckedAt: v.optional(v.number()),
          lastCheckedBy: v.optional(v.id("users")),
          restockResponsibility: v.optional(v.string()),
          notes: v.optional(v.string()),
        }),
      ),
    ),
    inventoryTemplateId: v.optional(v.id("inventoryTemplates")),
    propertyConditionCheckOverride: v.optional(v.union(
      v.literal("company_default"), v.literal("required"), v.literal("not_required")
    )),
  })
    .index("by_companyId", ["companyId"])
    .index("by_companyId_clientRelationshipId", [
      "companyId",
      "clientRelationshipId",
    ])
    .index("by_companyId_active", ["companyId", "active"]),

  jobs: defineTable({
    recurringFinancialSource: v.optional(recurringJobSource),
    commercialOccurrenceId: v.optional(v.id("commercialOccurrences")),
    acceptedServiceSnapshot: v.optional(acceptedServiceSnapshot),
    executionSnapshotId: v.optional(v.id("jobExecutionSnapshots")),
    companyId: v.id("companies"),
    serviceContactSnapshot: v.optional(v.object({
      name: v.optional(v.string()),
      phone: v.optional(v.string()),
      email: v.optional(v.string()),
    })),
    customerChargeCents: v.optional(v.number()),
    customerPricingStatus: v.optional(v.union(v.literal("pending"), v.literal("awaiting_acceptance"), v.literal("accepted"), v.literal("no_charge"))),
    customerPricingSource: v.optional(v.union(v.literal("direct_quote"), v.literal("accepted_proposal"), v.literal("post_service_quote"), v.literal("legacy_unknown"))),
    customerPricingRevision: v.optional(v.number()),
    customerPricingSnapshot: v.optional(v.object({ baseChargeCents: v.number(), addOns: v.array(v.object({ snapshotId: v.string(), name: v.string(), amountCents: v.number(), quantity: v.optional(v.number()), unitLabel: v.optional(v.string()) })), totalCents: v.number(), currency: v.literal("usd"), createdAt: v.number() })),
    customerAddOnsFinalizedRevision: v.optional(v.number()),
    customerAddOnsFinalizedAt: v.optional(v.number()),
    customerAddOnsFinalizedByUserId: v.optional(v.id("users")),
    customerPriceOfferId: v.optional(v.id("servicePriceOffers")),
    customerPriceProposalId: v.optional(v.id("proposals")),
    customerPriceProposalIssueId: v.optional(v.id("proposalIssues")),
    customerPriceConsent: v.optional(v.object({ source: v.union(v.literal("client_in_app"), v.literal("owner_reported_outside")), acceptedAt: v.number(), acceptedAmountCents: v.number(), clientUserId: v.optional(v.id("clientUsers")), recordedByUserId: v.optional(v.id("users")), evidenceNote: v.optional(v.string()), offerId: v.optional(v.id("servicePriceOffers")), proposalIssueId: v.optional(v.id("proposalIssues")) })),
    customerNoChargeReason: v.optional(v.union(v.literal("complimentary"), v.literal("waived"), v.literal("discounted_to_zero"))),
    customerNoChargeRecordedByUserId: v.optional(v.id("users")),
    customerNoChargeRecordedAt: v.optional(v.number()),
    clientRelationshipId: v.optional(v.id("clientRelationships")),
    propertyId: v.optional(v.id("properties")),
    cleanerIds: v.array(v.id("users")),
    // Monotonic assignment source revision; absent legacy rows start at zero.
    assignmentRevision: v.optional(v.number()),
    requiresPropertyConditionCheck: v.optional(v.boolean()),
    type: v.union(
      v.literal("standard"),
      v.literal("deep_clean"),
      v.literal("turnover"),
      v.literal("move_in_out"),
      v.literal("maintenance"),
      v.literal("post_construction"),
    ),
    status: v.union(
      v.literal("scheduled"),
      v.literal("confirmed"),
      v.literal("denied"),
      v.literal("in_progress"),
      v.literal("exception_review"),
      v.literal("submitted"),
      v.literal("approved"),
      v.literal("rework_requested"),
      v.literal("cancelled"),
    ),
    exceptionReviewRevision: v.optional(v.number()),
    visitEndedAt: v.optional(v.number()),
    visitEndedById: v.optional(v.id("users")),
    visitEndedByName: v.optional(v.string()),
    exceptionDisposition: v.optional(v.union(v.literal("pending"),v.literal("acknowledged"),v.literal("followup"))),
    scheduleRevision: v.optional(v.number()),
    scheduledDate: v.string(),
    startTime: v.optional(v.string()),
    durationMinutes: v.number(),
    notes: v.optional(v.string()),
    sourceProposalId: v.optional(v.id("proposals")),
    sourceClientRequestId: v.optional(v.id("clientRequests")),
    clientSchedulingNote: v.optional(v.string()),
    acceptedProposalAddOnSnapshots: v.optional(
      v.array(
        v.object({
          snapshotId: v.string(),
          sourceProposalId: v.id("proposals"),
          sourceProposalLineItemId: v.string(),
          originalSourceType: v.union(
            v.literal("request_snapshot"),
            v.literal("catalog"),
            v.literal("custom"),
          ),
          sourceClientRequestId: v.optional(v.id("clientRequests")),
          sourceCompanyAddOnId: v.optional(v.id("companyAddOns")),
          name: v.string(),
          pricingMethod: v.union(
            v.literal("flat"),
            v.literal("starting_at"),
            v.literal("per_unit"),
          ),
          unitPriceCents: v.number(),
          unitLabel: v.optional(v.string()),
          quantity: v.optional(v.number()),
          finalizedPriceCents: v.optional(v.number()),
          lineTotalCents: v.number(),
          billingCadence: v.union(v.literal("one_time"), v.literal("monthly")),
          executionApplicability: v.optional(
            v.union(v.literal("every_job"), v.literal("first_job")),
          ),
        }),
      ),
    ),
    requiredAddOnSnapshots: v.optional(
      v.array(
        v.object({
          sourceCompanyAddOnId: v.optional(v.id("companyAddOns")),
          snapshotId: v.string(),
          name: v.string(),
          quantity: v.optional(v.number()),
          unitLabel: v.optional(v.string()),
          executionRequirement: v.optional(
            v.union(v.literal("every_job"), v.literal("first_job")),
          ),
        }),
      ),
    ),
    commercialAccountId: v.optional(v.id("commercialAccounts")),
    residentialScheduleId: v.optional(v.id("residentialSchedules")),
    residentialOccurrenceId: v.optional(v.id("residentialOccurrences")),
    originalOccurrenceDate: v.optional(v.string()),
    residentialEpochId: v.optional(v.id("residentialEpochs")),
    residentialSlot: v.optional(v.number()),
    commercialScheduleId: v.optional(v.id("commercialSchedules")),
    generatedFromCommercialSchedule: v.optional(v.boolean()),
    requireConfirmation: v.optional(v.boolean()),
    reworkCount: v.number(),
    acceptanceStatus: v.optional(
      v.union(v.literal("pending"), v.literal("accepted"), v.literal("denied")),
    ),
    acceptedAt: v.optional(v.number()),
    deniedAt: v.optional(v.number()),
    denyReason: v.optional(v.string()),
    arrivedAt: v.optional(v.number()),
    startedAt: v.optional(v.number()),
    subscriptionExecutionAdmission: v.optional(executionAdmission),
    completedAt: v.optional(v.number()),
    cancelledAt: v.optional(v.number()),
    cancelledBy: v.optional(v.id("users")),
    cancelledByName: v.optional(v.string()),
    cancelReason: v.optional(
      v.union(
        v.literal("client_cancelled"),
        v.literal("weather"),
        v.literal("property_unavailable"),
        v.literal("staff_unavailable"),
        v.literal("duplicate_booking"),
        v.literal("scheduling_conflict"),
        v.literal("pricing_disagreement"),
        v.literal("safety_concern"),
        v.literal("other"),
      ),
    ),
    cancelNotes: v.optional(v.string()),
    approvedAt: v.optional(v.number()),
    // Administrative closure for historical timers, distinct from lifecycle completion.
    timerStoppedAt: v.optional(v.number()),
    currentPauseStartedAt: v.optional(v.number()),
    pauseHistory: v.optional(
      v.array(
        v.object({
          pausedAt: v.number(),
          resumedAt: v.optional(v.number()),
          durationMs: v.optional(v.number()),
          reason: v.union(
            v.literal("break"),
            v.literal("waiting_for_access"),
            v.literal("supplies"),
            v.literal("client_interruption"),
            v.literal("travel_between_service_areas"),
            v.literal("equipment_issue"),
            v.literal("other"),
          ),
          note: v.optional(v.string()),
          pausedByUserId: v.id("users"),
          resumedByUserId: v.optional(v.id("users")),
        }),
      ),
    ),
    sourceRedFlagId: v.optional(v.id("redFlags")),
    // Shared-job fields (set on the copy created in the partner's company)
    sharedFromJobId: v.optional(v.id("jobs")),
    sharedFromCompanyName: v.optional(v.string()),
    executionHistory: v.optional(v.array(executionEvidence)),
    submittedExecutionSequence: v.optional(v.number()),
    approvedExecutionSequence: v.optional(v.number()),
    compensationReviews: v.optional(v.array(v.object({ workerId: v.id("users"), executionSequence: v.number(), reason: v.string(), reviewedById: v.id("users"), reviewedAt: v.number() }))),
    // Planned cleaner pay amount (owner-set, before actual payment)
    plannedCleanerPayCents: v.optional(v.number()),
    // Cleaner payment pointer
    cleanerPaymentId: v.optional(v.id("cleanerPayments")),
    // Optional manager assignment (single manager per job)
    assignedManagerId: v.optional(v.id("users")),
    // Optional cleaner team assignment. Existing individual assignment remains cleanerIds.
    assignedTeamId: v.optional(v.id("teams")),
    // Inspection cycle: false after manager submits, true when owner reopens
    inspectionCycleOpen: v.optional(v.boolean()),
    activeQualityInspectionId: v.optional(v.id("managerInspections")),
    qualityInspectionSummary: v.optional(qualitySummary),
    // Property snapshot for shared jobs (Owner2 sees property info without owning the record)
    propertySnapshot: v.optional(
      v.object({
        name: v.optional(v.string()),
        type: v.optional(v.string()),
        address: v.optional(v.string()),
        accessInstructions: v.optional(v.string()),
        beds: v.optional(v.number()),
        baths: v.optional(v.number()),
        amenities: v.optional(v.array(v.string())),
        towelCount: v.optional(v.number()),
        sheetSets: v.optional(v.number()),
        pillowCount: v.optional(v.number()),
        ownerNotes: v.optional(v.string()),
        squareFootage: v.optional(v.number()),
        trashCanCount: v.optional(v.number()),
        restroomCount: v.optional(v.number()),
      }),
    ),
    // Calendar sync source metadata
    source: v.optional(
      v.union(v.literal("manual"), v.literal("calendar_sync")),
    ),
    sourceConnectionId: v.optional(v.id("calendarConnections")),
    sourcePlatform: v.optional(
      v.union(v.literal("airbnb"), v.literal("vrbo"), v.literal("other")),
    ),
    sourceReservationId: v.optional(v.id("calendarReservations")),
    // Inventory checklist snapshot (Sprint 2, Batch 4)
    // Snapshotted from property at job start; cleaners report status per item.
    inventoryChecklist: v.optional(
      v.array(
        v.object({
          name: v.string(),
          category: v.string(),
          parLevel: v.number(),
          required: v.boolean(),
          // Cleaner-reported fields
          status: v.optional(
            v.union(
              v.literal("ok"),
              v.literal("low"),
              v.literal("out"),
              v.literal("restocked"),
            ),
          ),
          reportedQty: v.optional(v.number()),
          note: v.optional(v.string()),
        }),
      ),
    ),
  })
    .index("by_companyId_propertyId_type", ["companyId", "propertyId", "type"])
    .index("by_companyId_status", ["companyId", "status"])
    .index("by_companyId_scheduledDate", ["companyId", "scheduledDate"])
    .index("by_companyId_status_type", ["companyId", "status", "type"])
    .index("by_companyId_clientRelationshipId_scheduledDate", [
      "companyId",
      "clientRelationshipId",
      "scheduledDate",
    ])
    .index("by_propertyId", ["propertyId"])
    .index("by_sourceClientRequestId", ["sourceClientRequestId"])
    .index("by_sourceProposalId", ["sourceProposalId"])
    .index("by_commercialAccount", ["commercialAccountId"])
    .index("by_residentialScheduleId_scheduledDate", ["residentialScheduleId", "scheduledDate"])
    .index("by_commercialSchedule", ["commercialScheduleId"]),

  forms: defineTable({
    executionSnapshotId: v.optional(v.id("jobExecutionSnapshots")),
    definitionId: v.optional(v.id("checklistDefinitions")),
    definitionRevisionId: v.optional(v.id("checklistRevisions")),
    jobId: v.id("jobs"),
    companyId: v.id("companies"),
    cleanerId: v.id("users"),
    cleanerScore: v.optional(v.number()),
    finalPass: v.optional(v.boolean()),
    signatureStorageId: v.optional(v.id("_storage")),
    photoStorageIds: v.optional(v.array(v.id("_storage"))),
    submittedAt: v.optional(v.number()),
    status: v.union(
      v.literal("in_progress"),
      v.literal("submitted"),
      v.literal("approved"),
      v.literal("rework_requested"),
    ),
    ownerNotes: v.optional(v.string()),
    maintenanceCost: v.optional(v.number()),
    maintenanceVendor: v.optional(v.string()),
  })
    .index("by_companyId", ["companyId"])
    .index("by_jobId", ["jobId"])
    .index("by_cleanerId", ["cleanerId"]),

  formItems: defineTable({
    periodic: v.optional(periodicSectionContext),
    addOn: v.optional(v.object({ lineKey: v.string(), name: v.string(), quantity: v.optional(v.number()), unitLabel: v.optional(v.string()) })),
    referencePhotoIds,
    sectionKey: v.optional(v.string()), taskKey: v.optional(v.string()),
    instructions: v.optional(v.string()), completionRequired: v.optional(v.boolean()),
    photoRequired: v.optional(v.boolean()), notesAllowed: v.optional(v.boolean()),
    completionConfirmation: v.optional(completionConfirmation),
    completionRevision: v.optional(v.number()),
    noteRevision: v.optional(v.number()), photoRevision: v.optional(v.number()),
    primaryNoteContributionId: v.optional(v.id("taskContributions")),
    primaryPhotoContributionId: v.optional(v.id("taskContributions")),
    additionalPhotoStorageId: v.optional(v.id("_storage")),
    contributionCount: v.optional(v.number()),
    lastContribution: v.optional(v.object({name:v.string(),at:v.number()})),
    formId: v.id("forms"),
    section: v.string(),
    itemName: v.string(),
    completed: v.boolean(),
    note: v.optional(v.string()),
    isRedFlag: v.boolean(),
    photoStorageId: v.optional(v.id("_storage")),
    order: v.number(),
  })
    .index("by_formId", ["formId"])
    .index("by_formId_section", ["formId", "section"])
    .index("by_formId_sectionKey", ["formId", "sectionKey"]),

  redFlags: defineTable({
    companyId: v.id("companies"),
    propertyId: v.id("properties"),
    jobId: v.id("jobs"),
    formItemId: v.optional(v.id("formItems")),
    category: v.union(
      v.literal("damage"),
      v.literal("safety"),
      v.literal("cleanliness"),
      v.literal("maintenance"),
      v.literal("inspection"),
      v.literal("other"),
    ),
    severity: v.union(
      v.literal("low"),
      v.literal("medium"),
      v.literal("high"),
      v.literal("critical"),
    ),
    note: v.string(),
    photoStorageId: v.optional(v.id("_storage")),
    status: v.union(
      v.literal("open"),
      v.literal("acknowledged"),
      v.literal("in_progress"),
      v.literal("resolved"),
      v.literal("wont_fix"),
    ),
    ownerNote: v.optional(v.string()),
    maintenanceJobId: v.optional(v.id("jobs")),
    inspectionId: v.optional(v.id("managerInspections")),
  })
    .index("by_companyId_status", ["companyId", "status"])
    .index("by_jobId", ["jobId"])
    .index("by_propertyId", ["propertyId"]),

  workerDeclineReviews: defineTable(workerDeclineReviewFields)
    .index("by_company_job_status", ["companyId", "jobId", "status"])
    .index("by_job_worker", ["jobId", "workerId"])
    .index("by_job_worker_status", ["jobId", "workerId", "status"]),

  operationalEmailDeliveries: defineTable({
    companyId: v.id("companies"), jobId: v.id("jobs"), recipientId: v.id("users"),
    eventKey: v.string(), event: operationalEmailEvent, state: deliveryState,
    attemptCount: v.number(), attempts: v.array(attemptSummary),
    createdAt: v.number(), updatedAt: v.number(), nextAttemptAt: v.optional(v.number()),
    claimExpiresAt: v.optional(v.number()), sendStartedAt: v.optional(v.number()),
    category: v.optional(errorCategory), providerMessageId: v.optional(v.string()),
    scheduledFunctionId: v.optional(v.id("_scheduled_functions")),
  })
    .index("by_company_event_recipient", ["companyId", "eventKey", "recipientId"])
    .index("by_company_createdAt", ["companyId", "createdAt"])
    .index("by_state_nextAttemptAt", ["state", "nextAttemptAt"])
    .index("by_state_claimExpiresAt", ["state", "claimExpiresAt"]),

  clientSchedulingEvents: defineTable(clientSchedulingEventFields)
    .index("by_job_kind_revision", ["jobId", "kind", "revision"])
    .index("by_client_created", ["clientUserId"])
    .index("by_client_request", ["clientUserId", "requestId"]),

  notifications: defineTable({
    scheduleChange: v.optional(jobScheduleChange),
    companyId: v.id("companies"),
    userId: v.id("users"),
    type: v.union(
      v.literal("job_schedule_changed"),
      v.literal("job_assigned"),
      v.literal("job_confirmed"),
      v.literal("job_denied"),
      v.literal("worker_decline_review"),
      v.literal("job_cancelled"),
      v.literal("job_started"),
      v.literal("job_submitted"),
      v.literal("job_approved"),
      v.literal("job_accepted"),
      v.literal("job_reassigned"),
      v.literal("rework_requested"),
      v.literal("red_flag"),
      v.literal("invite"),
      v.literal("job_shared"),
      v.literal("partner_request"),
      v.literal("partner_accepted"),
      v.literal("shared_job_accepted"),
      v.literal("shared_job_rejected"),
      v.literal("new_client_request"),
      v.literal("proposal_accepted"),
      v.literal("proposal_declined"),
      v.literal("inspection_submitted"),
      v.literal("calendar_sync_alert"),
      v.literal("service_agreement_accepted"),
      v.literal("service_agreement_declined"),
      v.literal("commercial_account_paused"),
      v.literal("commercial_account_resumed"),
      v.literal("commercial_account_ended"),
    ),
    title: v.string(),
    message: v.string(),
    read: v.boolean(),
    relatedJobId: v.optional(v.id("jobs")),
    relatedClientRequestId: v.optional(v.id("clientRequests")),
    relatedCommercialAccountId: v.optional(v.id("commercialAccounts")),
  })
    .index("by_userId_created", ["userId"])
    .index("by_userId_read", ["userId", "read"])
    .index("by_companyId", ["companyId"]),

  auditLog: defineTable({
    companyId: v.id("companies"),
    userId: v.id("users"),
    action: v.string(),
    entityType: v.string(),
    entityId: v.string(),
    details: v.optional(v.string()),
    timestamp: v.number(),
  }).index("by_companyId_timestamp", ["companyId", "timestamp"])
    .index("by_companyId_entityType_entityId", ["companyId", "entityType", "entityId"]),

  companyAddOns: defineTable({
    checklistDefinitionId: v.optional(v.id("checklistDefinitions")),
    companyId: v.id("companies"),
    name: v.string(),
    description: v.optional(v.string()),
    pricingMethod: v.union(
      v.literal("flat"),
      v.literal("starting_at"),
      v.literal("per_unit"),
    ),
    priceCents: v.number(),
    unitLabel: v.optional(v.string()),
    isActive: v.boolean(),
    isPublic: v.boolean(),
    displayOrder: v.number(),
    estimatedDurationMinutes: v.optional(v.number()),
    internalNotes: v.optional(v.string()),
    presetKey: v.optional(v.string()),
    createdByUserId: v.id("users"),
    createdAt: v.number(),
    updatedAt: v.number(),
    archivedAt: v.optional(v.number()),
    archivedByUserId: v.optional(v.id("users")),
  })
    .index("by_companyId", ["companyId"])
    .index("by_companyId_displayOrder", ["companyId", "displayOrder"])
    .index("by_companyId_active_displayOrder", [
      "companyId",
      "isActive",
      "displayOrder",
    ])
    .index("by_companyId_presetKey", ["companyId", "presetKey"]),

  // Owner-to-Owner job sharing (Phase 1)

  partnerContacts: defineTable({
    companyId: v.id("companies"),
    name: v.string(),
    email: v.string(),
    notes: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_companyId", ["companyId"]),

  ownerConnections: defineTable({
    companyAId: v.id("companies"),
    companyBId: v.id("companies"),
    status: v.optional(
      v.union(
        v.literal("pending"),
        v.literal("active"),
        v.literal("declined"),
        v.literal("disconnected"),
      ),
    ),
    initiatorCompanyId: v.optional(v.id("companies")),
    createdAt: v.number(),
    respondedAt: v.optional(v.number()),
  })
    .index("by_companyAId", ["companyAId"])
    .index("by_companyBId", ["companyBId"])
    .index("by_companyBId_status", ["companyBId", "status"])
    .index("by_companyAId_status", ["companyAId", "status"]),

  sharedJobs: defineTable({
    governingTermsId: v.optional(v.id("outgoingTerms")),
    originalJobId: v.id("jobs"),
    copiedJobId: v.id("jobs"),
    fromCompanyId: v.id("companies"),
    toCompanyId: v.id("companies"),
    sharePackage: v.boolean(),
    status: v.union(
      v.literal("pending"),
      v.literal("accepted"),
      v.literal("rejected"),
      v.literal("in_progress"),
      v.literal("completed"),
    ),
    respondedAt: v.optional(v.number()),
    // Completion package fields (populated when sharePackage=true and job is completed)
    completionNotes: v.optional(v.string()),
    checklistSummary: v.optional(v.string()),
    photoStorageIds: v.optional(v.array(v.id("_storage"))),
    completedAt: v.optional(v.number()),
  })
    .index("by_originalJobId", ["originalJobId"])
    .index("by_copiedJobId", ["copiedJobId"])
    .index("by_fromCompanyId", ["fromCompanyId"])
    .index("by_toCompanyId", ["toCompanyId"])
    .index("by_toCompanyId_status", ["toCompanyId", "status"]),

  // Owner Mini Sites (v1)

  companySites: defineTable({
    serviceDefinitions: v.optional(v.array(companyService)),
    serviceRevision: v.optional(v.number()),
    appearance: v.optional(miniSiteAppearanceValidator),
    companyId: v.id("companies"),
    slug: v.string(),
    isPublished: v.optional(v.boolean()),
    applicationsEnabled: v.optional(v.boolean()),
    templateId: miniSiteTemplateValidator,
    brandName: v.string(),
    bio: v.string(),
    serviceArea: v.string(),
    additionalServiceAreas: v.optional(v.array(v.string())),
    logoUrl: v.optional(v.string()),
    heroImageUrl: v.optional(v.string()),
    // v1 polish
    services: v.optional(v.array(v.string())),
    publicEmail: v.optional(v.string()),
    publicPhone: v.optional(v.string()),
    metaDescription: v.optional(v.string()),
    sections: v.optional(miniSiteSectionsValidator),
    presentation: v.optional(miniSitePresentationValidator),
    testimonialSelection: v.optional(testimonialSelection),
    media: v.optional(micrositeMediaConfig),
    mediaDeliverySuspended: v.optional(v.boolean()),
    resources: v.optional(micrositeResources),
  })
    .index("by_companyId", ["companyId"])
    .index("by_slug", ["slug"]),

  micrositePdfInspections: defineTable({
    designationKey: v.optional(v.string()),
    companyId: v.id("companies"), resourceId: v.id("companyResources"), storageId: v.id("_storage"),
    policy: v.string(), inspector: v.string(), status: pdfJobStatus, checkedAt: v.number(),
    attempts: v.number(), nonce: v.optional(v.string()), leaseUntil: v.number(), claimed: v.optional(v.boolean()),
    diagnostics: v.optional(pdfDiagnostics),
  }).index("by_version", ["resourceId", "storageId", "policy", "inspector"])
    .index("by_status_lease", ["status", "leaseUntil"]),

  micrositePdfUsage: defineTable({ key: v.string(), day: v.number(), launches: v.number(), suspended: v.boolean() })
    .index("by_key", ["key"]),

  micrositePdfDelivery: defineTable({ companyId: v.id("companies"), windowStart: v.number(), bytes: v.number() })
    .index("by_company", ["companyId"]),

  micrositeMediaAssets: defineTable({
    companyId: v.id("companies"),
    ownerId: v.id("users"),
    purpose: mediaPurpose,
    state: mediaState,
    requestId: v.string(),
    publicKey: v.string(),
    storageTag: v.string(),
    uploadClaims: v.optional(v.number()),
    reservedBytes: v.number(),
    inputMime: mediaMime,
    expiresAt: v.number(),
    lease: v.optional(v.string()),
    leaseUntil: v.optional(v.number()),
    storageId: v.optional(v.id("_storage")),
    bytes: v.optional(v.number()),
    mime: v.optional(mediaMime),
    width: v.optional(v.number()),
    height: v.optional(v.number()),
  })
    .index("by_company_request", ["companyId", "requestId"])
    .index("by_company_state_expiry", ["companyId", "state", "expiresAt"])
    .index("by_state_expiry", ["state", "expiresAt"])
    .index("by_storage", ["storageId"]),

  micrositeMediaDelivery: defineTable({
    companyId: v.id("companies"),
    windowStart: v.number(),
    bytes: v.number(),
  }).index("by_company", ["companyId"]),

  // Cleaner Leads (v1)

  cleanerLeads: defineTable({
    companyId: v.id("companies"),
    createdAt: v.number(),
    status: v.union(
      v.literal("new"),
      v.literal("reviewed"),
      v.literal("contacted"),
      v.literal("archived"),
    ),
    name: v.string(),
    email: v.string(),
    phone: v.optional(v.string()),
    city: v.optional(v.string()),
    hasCar: v.optional(v.boolean()),
    experience: v.optional(v.string()),
    availability: v.optional(v.string()),
    notes: v.optional(v.string()),
  })
    .index("by_companyId_createdAt", ["companyId", "createdAt"])
    .index("by_companyId_status_createdAt", [
      "companyId",
      "status",
      "createdAt",
    ]),

  // Client Portal (Phase 1)

  // Affiliate Attribution (revenue tracking)
  affiliateAttributions: defineTable({
    purchaserUserId: v.id("users"),
    referrerUserId: v.id("users"),
    stripeCustomerId: v.optional(v.string()),
    stripeSubscriptionId: v.optional(v.string()),
    attributionType: v.optional(
      v.union(v.literal("subscription_created"), v.literal("invoice_paid")),
    ),
    stripeInvoiceId: v.optional(v.string()),
    amountCents: v.optional(v.number()),
    currency: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_purchaserUserId", ["purchaserUserId"])
    .index("by_referrerUserId", ["referrerUserId"])
    .index("by_stripeSubscriptionId", ["stripeSubscriptionId"])
    .index("by_stripeInvoiceId", ["stripeInvoiceId"]),

  // Affiliate Ledger (payout-ready foundation)
  affiliateLedger: defineTable({
    referrerUserId: v.id("users"),
    periodType: v.union(v.literal("monthly"), v.literal("weekly")),
    periodStart: v.number(),
    periodEnd: v.number(),
    attributedRevenueCents: v.number(),
    commissionRate: v.number(),
    commissionCents: v.number(),
    status: v.union(v.literal("open"), v.literal("locked"), v.literal("paid")),
    createdAt: v.number(),
    lockedAt: v.optional(v.number()),
    paidAt: v.optional(v.number()),
    notes: v.optional(v.string()),
    payoutBatchId: v.optional(v.id("affiliatePayoutBatches")),
    payoutRequestId: v.optional(v.id("affiliatePayoutRequests")),
  })
    .index("by_referrerUserId", ["referrerUserId"])
    .index("by_referrerUserId_periodType_periodStart", [
      "referrerUserId",
      "periodType",
      "periodStart",
    ]),

  // Affiliate Payout Batches (manual bookkeeping + Stripe)
  affiliatePayoutBatches: defineTable({
    createdAt: v.number(),
    createdByUserId: v.id("users"),
    method: v.string(),
    notes: v.optional(v.string()),
    totalCommissionCents: v.number(),
    ledgerIds: v.array(v.id("affiliateLedger")),
    status: v.union(v.literal("recorded"), v.literal("voided")),
    voidedAt: v.optional(v.number()),
    // Stripe payout fields
    stripeTransferId: v.optional(v.string()),
    payoutStatus: v.optional(
      v.union(
        v.literal("recorded"),
        v.literal("processing"),
        v.literal("paid"),
        v.literal("failed"),
        v.literal("voided"),
      ),
    ),
    payoutErrorMessage: v.optional(v.string()),
    paidAt: v.optional(v.number()),
    processingAt: v.optional(v.number()),
  })
    .index("by_createdAt", ["createdAt"])
    .index("by_status", ["status"])
    .index("by_createdByUserId_createdAt", ["createdByUserId", "createdAt"]),

  // Affiliate Payout Requests (affiliate-initiated)
  affiliatePayoutRequests: defineTable({
    referrerUserId: v.id("users"),
    status: v.union(
      v.literal("submitted"),
      v.literal("approved"),
      v.literal("denied"),
      v.literal("cancelled"),
      v.literal("completed"),
    ),
    ledgerIds: v.array(v.id("affiliateLedger")),
    totalCommissionCents: v.number(),
    totalRevenueCents: v.number(),
    notes: v.optional(v.string()),
    adminNotes: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
    approvedAt: v.optional(v.number()),
    deniedAt: v.optional(v.number()),
    cancelledAt: v.optional(v.number()),
    completedAt: v.optional(v.number()),
    payoutBatchId: v.optional(v.id("affiliatePayoutBatches")),
  })
    .index("by_referrerUserId_createdAt", ["referrerUserId", "createdAt"])
    .index("by_status_createdAt", ["status", "createdAt"])
    .index("by_payoutBatchId", ["payoutBatchId"]),

  smartPricingProfiles: defineTable({
    companyId: v.id("companies"),
    currentRevisionId: v.optional(v.id("smartPricingProfileRevisions")),
    archivedAt: v.optional(v.number()),
  }).index("by_companyId_archivedAt", ["companyId", "archivedAt"]),

  smartPricingProfileRevisions: defineTable({
    companyId: v.id("companies"),
    profileId: v.id("smartPricingProfiles"),
    name: v.string(),
    defaults: estimateBaseValidator,
    createdBy: v.id("users"),
    createdAt: v.number(),
  }),

  smartEstimates: defineTable({
    customerFactUse: v.optional(requestFactUse),
    addOnSelections: v.optional(v.array(estimateAddOnSelection)),
    companyId: v.id("companies"),
    clientRequestId: v.optional(v.id("clientRequests")),
    ...privateDraftFields,
    serviceContext: v.optional(serviceContext),
    clientRelationshipId: v.optional(v.id("clientRelationships")),
    walkthroughId: v.optional(v.id("walkthroughs")),
    propertyId: v.optional(v.id("properties")),
    draftRevision: v.number(),
    input: estimateBaseValidator,
    profileRevisionId: v.optional(v.id("smartPricingProfileRevisions")),
    override: v.optional(estimateOverrideValidator),
  }).index("by_companyId_clientRequestId", ["companyId", "clientRequestId"])
    .index("by_companyId_archivedAt_updatedAt", ["companyId", "archivedAt", "updatedAt"])
    .index("by_companyId_creationReceipt", ["companyId", "creationReceipt"])
    .index("by_companyId_walkthroughId", ["companyId", "walkthroughId"]),

  smartEstimateRevisions: defineTable({
    customerFactUse: v.optional(requestFactUse),
    approvalVersion: v.optional(v.literal(2)),
    selectionSnapshot: v.optional(v.array(estimateAddOnSelection)),
    quoteBreakdown: v.optional(quoteBreakdown),
    companyId: v.id("companies"),
    estimateId: v.id("smartEstimates"),
    draftRevision: v.number(),
    walkthroughId: v.optional(v.id("walkthroughs")),
    propertyId: v.optional(v.id("properties")),
    clientRelationshipId: v.optional(v.id("clientRelationships")),
    input: estimateBaseValidator,
    override: v.optional(estimateOverrideValidator),
    profileRevisionRef: v.optional(v.string()),
    profileRevisionId: v.optional(v.id("smartPricingProfileRevisions")),
    proposalId: v.optional(v.id("proposals")),
    serviceContext: v.optional(serviceContext),
    addOnSnapshot: v.array(proposalAddOnLineValidator),
    engineVersion: v.number(),
    recommendedBaseCents: v.number(),
    approvedBaseCents: v.number(),
    addOnOneTimeTotalCents: v.number(),
    addOnMonthlyTotalCents: v.number(),
    approvedByUserId: v.id("users"),
    approvedAt: v.number(),
  }).index("by_estimateId", ["estimateId"]),

  proposals: defineTable({
    publicationVersion: v.optional(v.literal(1)),
    portalPublishedIssueId: v.optional(v.id("proposalIssues")),
    recurringQuote: v.optional(recurringProposalQuote),
    billingIntention: v.optional(billingIntention),
    scopeImport: v.optional(v.object({ walkthroughId: v.id("walkthroughs"), sourceRevision: v.number(), resultScope: v.string() })),
    estimateManagedLines: v.optional(v.array(estimateManagedLine)),
    estimateTransfer: v.optional(transferReceipt),
    propertyId: v.optional(v.id("properties")),
    serviceType: v.optional(serviceType),
    preliminaryEmail: v.optional(v.string()),
    preliminaryPhone: v.optional(v.string()),
    archivedAt: v.optional(v.number()),
    restoredAt: v.optional(v.number()),
    companyId: v.id("companies"),
    clientRelationshipId: v.optional(v.id("clientRelationships")),
    clientRequestId: v.optional(v.id("clientRequests")),
    sourceWalkthroughId: v.optional(v.id("walkthroughs")),
    sourceKind: v.optional(v.union(v.literal("request"), v.literal("walkthrough"), v.literal("independent"))),
    createdByUserId: v.id("users"),
    title: v.string(),
    clientName: v.optional(v.string()),
    businessName: v.optional(v.string()),
    propertyAddress: v.optional(v.string()),
    serviceFrequency: v.optional(
      v.union(
        v.literal("one_time"),
        v.literal("weekly"),
        v.literal("biweekly"),
        v.literal("monthly"),
        v.literal("quarterly"),
        v.literal("custom"),
      ),
    ),
    serviceFrequencyNotes: v.optional(v.string()),
    scopeOfWork: v.optional(v.string()),
    assessmentSuggestedMonthlyPriceCents: v.optional(v.number()),
    presentation: v.optional(proposalPresentationValidator),
    appliedEstimateRevisionId: v.optional(v.id("smartEstimateRevisions")),
    monthlyPriceCents: v.optional(v.number()),
    oneTimePriceCents: v.optional(v.number()),
    addOnLineItems: v.optional(v.array(proposalAddOnLineValidator)),
    notes: v.optional(v.string()),
    status: v.union(
      v.literal("draft"),
      v.literal("sent"),
      v.literal("accepted"),
      v.literal("declined"),
    ),
    sentAt: v.optional(v.number()),
    acceptedAt: v.optional(v.number()),
    declinedAt: v.optional(v.number()),
    proposalTokenHash: v.optional(v.string()),
    proposalTokenCreatedAt: v.optional(v.number()),
    proposalResponseNote: v.optional(v.string()),
    currentIssueId: v.optional(v.id("proposalIssues")),
    pendingDeliveryAttemptId: v.optional(v.id("transactionalDocumentDeliveryAttempts")),
    responseIssueId: v.optional(v.id("proposalIssues")),
    responseSource: v.optional(v.union(v.literal("client_token"), v.literal("client_portal"), v.literal("owner_reported"))),
    responseRecordedByUserId: v.optional(v.id("users")),
    responseClientUserId: v.optional(v.id("clientUsers")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_companyId", ["companyId"])
      .index("by_companyId_status_archivedAt_updatedAt", ["companyId", "status", "archivedAt", "updatedAt"])
      .searchIndex("search_title", { searchField: "title", filterFields: ["companyId", "status", "archivedAt"] })
    .index("by_companyId_clientRelationshipId_updatedAt", [
      "companyId",
      "clientRelationshipId",
      "updatedAt",
    ])
    .index("by_clientRequestId", ["clientRequestId"])
    .index("by_companyId_status", ["companyId", "status"])
    .index("by_proposalTokenHash", ["proposalTokenHash"]),

  // Operation metadata only; content stays on the canonical proposal.
  proposalActivations: defineTable({
    companyId: v.id("companies"), proposalId: v.id("proposals"), issueId: v.id("proposalIssues"),
    intent: activationIntent, actorId: v.id("users"), createdAt: v.number(), result: activationResult,
  }).index("by_companyId_issueId_intent", ["companyId", "issueId", "intent"]),
  proposalWorkspaceOperations: defineTable({
    companyId: v.id("companies"), actorId: v.id("users"), operationKey: v.string(),
    proposalId: v.id("proposals"), resultRevision: v.number(),
    issueId: v.optional(v.id("proposalIssues")), operationKind: v.optional(v.string()),
  }).index("by_companyId_actorId_operationKey", ["companyId", "actorId", "operationKey"]),

  proposalIssues: defineTable({
    publicationVersion: v.optional(v.literal(1)),

    companyId: v.id("companies"),
    proposalId: v.id("proposals"),
    issueNumber: v.number(),
    appliedEstimateRevisionId: v.optional(v.id("smartEstimateRevisions")),
    content: proposalIssueContentValidator,
    preparedAt: v.number(),
    issuedAt: v.optional(v.number()),
    withdrawnAt: v.optional(v.number()),
    tokenNonce: v.optional(v.string()),
    tokenHash: v.optional(v.string()),
    tokenCreatedAt: v.optional(v.number()),
  })
    .index("by_proposal", ["proposalId", "issueNumber"])
    .index("by_tokenHash", ["tokenHash"]),

  guestInvoiceSessions: defineTable({
    proofHash: v.string(),
    deliveryId: v.id("transactionalDocumentDeliveryAttempts"),
    expiresAt: v.number(),
  }).index("by_proof", ["proofHash"]),

  transactionalDocumentDeliveryAttempts: defineTable({
    guestHash: v.optional(v.string()),
    recipientRevision: v.optional(v.number()),
    accessRevision: v.optional(v.number()),
    guestExpiresAt: v.optional(v.number()),
    companyId: v.id("companies"),
    documentKind: v.union(v.literal("proposal"), v.literal("service_agreement"), v.literal("invoice")),
    documentId: v.string(),
    issueId: v.string(),
    channel: v.union(v.literal("email"), v.literal("owner_reported_outside_send"), v.literal("link"), v.literal("portal")),
    recipientEmail: v.optional(v.string()),
    attemptedAt: v.number(),
    resultAt: v.optional(v.number()),
    result: v.union(v.literal("pending"), v.literal("provider_accepted"), v.literal("failed"), v.literal("unknown"), v.literal("owner_reported"), v.literal("skipped")),
    requestKey: v.optional(v.string()),
    actorUserId: v.optional(v.id("users")),
    relationshipId: v.optional(v.id("clientRelationships")),
    clientUserId: v.optional(v.id("clientUsers")),
    claimExpiresAt: v.optional(v.number()),
    sendStartedAt: v.optional(v.number()),
    errorCategory: v.optional(v.string()),
    providerMessageId: v.optional(v.string()),
  })
    .index("by_guest_hash", ["guestHash"])
    .index("by_document", ["documentKind", "documentId", "attemptedAt"])
    .index("by_document_request", ["documentKind", "documentId", "requestKey"]),

  walkthroughs: defineTable({
    customerFactUse: v.optional(requestFactUse),
    privatePhotos: v.optional(v.array(privatePhoto)),
    editRevision: v.optional(v.number()),
    creationReceipt: v.optional(v.string()),
    lastOperationReceipt: v.optional(v.string()),
    associationReceipt: v.optional(v.string()),
    archivedFromStatus: v.optional(v.union(v.literal("draft"), v.literal("completed"), v.literal("proposal_created"))),
    companyId: v.id("companies"),
    clientRelationshipId: v.optional(v.id("clientRelationships")),
    clientRequestId: v.optional(v.id("clientRequests")),
    propertyId: v.optional(v.id("properties")),
    commercialAccountId: v.optional(v.id("commercialAccounts")),
    proposalId: v.optional(v.id("proposals")),
    title: v.string(),
    walkthroughType: serviceType,
    status: v.union(
      v.literal("draft"),
      v.literal("completed"),
      v.literal("proposal_created"),
      v.literal("archived"),
    ),
    scheduledDate: v.optional(v.string()),
    scheduledStartTime: v.optional(v.string()),
    scheduledEndTime: v.optional(v.string()),
    assignedManagerId: v.optional(v.id("users")),
    appointmentStatus: v.optional(
      v.union(
        v.literal("draft"),
        v.literal("scheduled"),
        v.literal("completed"),
        v.literal("cancelled"),
      ),
    ),
    schedulingNotes: v.optional(v.string()),
    scheduledAt: v.optional(v.number()),
    startedAt: v.optional(v.number()),
    rescheduledAt: v.optional(v.number()),
    cancelledAt: v.optional(v.number()),
    completedAt: v.optional(v.number()),
    contactName: v.optional(v.string()),
    contactEmail: v.optional(v.string()),
    contactPhone: v.optional(v.string()),
    address: v.optional(v.string()),
    squareFootage: v.optional(v.number()),
    bedrooms: v.optional(v.number()),
    bathrooms: v.optional(v.number()),
    serviceFrequencyRecommendation: v.optional(v.string()),
    estimatedHours: v.optional(v.number()),
    recommendedCleanerCount: v.optional(v.number()),
    estimatedMonthlyValueCents: v.optional(v.number()),
    rooms: v.optional(
      v.array(
        v.object({
          name: v.string(),
          roomType: v.string(),
          notes: v.optional(v.string()),
          condition: v.optional(v.string()),
          estimatedMinutes: v.optional(v.number()),
        }),
      ),
    ),
    scopeNotes: v.optional(v.string()),
    proposalReadyScopeText: v.optional(v.string()),
    supplyNotes: v.optional(v.string()),
    accessNotes: v.optional(v.string()),
    riskNotes: v.optional(v.string()),
    staffingNotes: v.optional(v.string()),
    proposalNotes: v.optional(v.string()),
    photos: v.optional(
      v.array(
        v.object({
          url: v.string(),
          caption: v.optional(v.string()),
          uploadedAt: v.number(),
        }),
      ),
    ),
    fieldSetVersion: v.optional(v.string()),
    structuredResponses: v.optional(
      v.array(
        v.object({
          key: v.string(),
          groupKey: v.string(),
          valueType: v.union(
            v.literal("text"),
            v.literal("number"),
            v.literal("boolean"),
            v.literal("select"),
            v.literal("multi_select"),
          ),
          textValue: v.optional(v.string()),
          numberValue: v.optional(v.number()),
          booleanValue: v.optional(v.boolean()),
          stringValues: v.optional(v.array(v.string())),
        }),
      ),
    ),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_company", ["companyId"])
    .index("by_companyId_scheduledDate", ["companyId", "scheduledDate"])
    .index("by_companyId_clientRelationshipId_updatedAt", [
      "companyId",
      "clientRelationshipId",
      "updatedAt",
    ])
    .index("by_clientRequest", ["clientRequestId"])
    .index("by_companyId_clientRequestId_status", ["companyId", "clientRequestId", "status"])
    .index("by_property", ["propertyId"])
    .index("by_commercialAccount", ["commercialAccountId"])
    .index("by_proposal", ["proposalId"])
    .index("by_companyId_creationReceipt", ["companyId", "creationReceipt"])
    .index("by_companyId_updatedAt", ["companyId", "updatedAt"]),

  documentTemplates: defineTable({
    companyId: v.id("companies"),
    type: v.union(
      v.literal("service_agreement"),
      v.literal("proposal"),
      v.literal("employee_agreement"),
      v.literal("nda"),
      v.literal("safety_policy"),
      v.literal("other"),
    ),
    name: v.string(),
    body: v.string(),
    isDefault: v.optional(v.boolean()),
    source: v.optional(
      v.union(
        v.literal("scrub_default"),
        v.literal("scrub_editor"),
        v.literal("uploaded_pdf"),
      ),
    ),
    status: v.optional(v.union(v.literal("active"), v.literal("archived"))),
    version: v.optional(v.number()),
    description: v.optional(v.string()),
    mergeFieldSet: v.optional(v.string()),
    createdByUserId: v.optional(v.id("users")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_company_type", ["companyId", "type"])
    .index("by_company_type_default", ["companyId", "type", "isDefault"]),

  serviceAgreements: defineTable({
    acceptedServiceSnapshot: v.optional(acceptedServiceSnapshot),
    companyId: v.id("companies"),
    clientRelationshipId: v.optional(v.id("clientRelationships")),
    proposalId: v.id("proposals"),
    clientRequestId: v.optional(v.id("clientRequests")),
    commercialAccountId: v.optional(v.id("commercialAccounts")),
    templateId: v.optional(v.id("documentTemplates")),
    templateNameAtGeneration: v.optional(v.string()),
    templateVersionAtGeneration: v.optional(v.number()),
    templateBody: v.optional(v.string()),
    contentMode: v.optional(v.literal("structured")),
    title: v.string(),
    status: v.union(
      v.literal("draft"),
      v.literal("ready"),
      v.literal("sent"),
      v.literal("signed"),
      v.literal("cancelled"),
    ),
    agreementType: v.literal("commercial_cleaning"),
    clientName: v.optional(v.string()),
    propertyAddress: v.optional(v.string()),
    servicesIncluded: v.optional(v.string()),
    priceSummary: v.optional(v.string()),
    billingSchedule: v.optional(v.string()),
    specialInstructions: v.optional(v.string()),
    exceptions: v.optional(v.string()),
    body: v.optional(v.string()),
    effectiveStartDate: v.optional(v.string()),
    effectiveEndDate: v.optional(v.string()),
    renewalDate: v.optional(v.string()),
    serviceFrequency: v.optional(v.string()),
    contractAmountCents: v.optional(v.number()),
    paymentTerms: v.optional(v.string()),
    scopeOfWork: v.optional(v.string()),
    terms: v.optional(v.string()),
    notes: v.optional(v.string()),
    acceptedProposalAddOnSnapshots: v.optional(
      v.array(
        v.object({
          snapshotId: v.string(),
          sourceProposalId: v.id("proposals"),
          sourceProposalLineItemId: v.string(),
          originalSourceType: v.union(
            v.literal("request_snapshot"),
            v.literal("catalog"),
            v.literal("custom"),
          ),
          sourceClientRequestId: v.optional(v.id("clientRequests")),
          sourceCompanyAddOnId: v.optional(v.id("companyAddOns")),
          name: v.string(),
          pricingMethod: v.union(
            v.literal("flat"),
            v.literal("starting_at"),
            v.literal("per_unit"),
          ),
          unitPriceCents: v.number(),
          unitLabel: v.optional(v.string()),
          quantity: v.optional(v.number()),
          finalizedPriceCents: v.optional(v.number()),
          lineTotalCents: v.number(),
          billingCadence: v.union(v.literal("one_time"), v.literal("monthly")),
        }),
      ),
    ),
    createdAt: v.number(),
    updatedAt: v.number(),
    readyAt: v.optional(v.number()),
    sentAt: v.optional(v.number()),
    signedAt: v.optional(v.number()),
    cancelledAt: v.optional(v.number()),
    publicTokenHash: v.optional(v.string()),
    publicTokenCreatedAt: v.optional(v.number()),
    signerName: v.optional(v.string()),
    clientResponseNote: v.optional(v.string()),
    clientRespondedAt: v.optional(v.number()),
    declinedAt: v.optional(v.number()),
    voidedAt: v.optional(v.number()),
    currentIssueId: v.optional(v.id("serviceAgreementIssues")),
    pendingDeliveryAttemptId: v.optional(v.id("transactionalDocumentDeliveryAttempts")),
    acknowledgedAt: v.optional(v.number()),
    acknowledgedIssueId: v.optional(v.id("serviceAgreementIssues")),
    acknowledgedByClientUserId: v.optional(v.id("clientUsers")),
    declinedIssueId: v.optional(v.id("serviceAgreementIssues")),
    declinedByClientUserId: v.optional(v.id("clientUsers")),
    signedReceivedIssueId: v.optional(v.id("serviceAgreementIssues")),
    signedReceivedRecordedByUserId: v.optional(v.id("users")),
    signedReceivedSource: v.optional(v.literal("owner_reported_external")),
  })
    .index("by_company", ["companyId"])
    .index("by_companyId_clientRelationshipId_updatedAt", [
      "companyId",
      "clientRelationshipId",
      "updatedAt",
    ])
    .index("by_proposal", ["proposalId"])
    .index("by_clientRequest", ["clientRequestId"])
    .index("by_commercialAccount", ["commercialAccountId"]),

  serviceAgreementIssues: defineTable({
    companyId: v.id("companies"),
    agreementId: v.id("serviceAgreements"),
    issueNumber: v.number(),
    content: serviceAgreementIssueContentValidator,
    templateId: v.optional(v.id("documentTemplates")),
    templateName: v.optional(v.string()),
    templateVersion: v.optional(v.number()),
    preparedAt: v.number(),
    issuedAt: v.optional(v.number()),
    withdrawnAt: v.optional(v.number()),
  }).index("by_agreement", ["agreementId", "issueNumber"]),

  commercialAccounts: defineTable({
    acceptedServiceSnapshot: v.optional(acceptedServiceSnapshot),
    companyId: v.id("companies"),
    clientRelationshipId: v.optional(v.id("clientRelationships")),
    sourceLeadId: v.optional(v.id("clientRequests")),
    clientRequestId: v.optional(v.id("clientRequests")),
    sourceProposalId: v.optional(v.id("proposals")),
    serviceAgreementId: v.optional(v.id("serviceAgreements")),
    clientName: v.string(),
    contactName: v.optional(v.string()),
    contactEmail: v.optional(v.string()),
    contactPhone: v.optional(v.string()),
    serviceAddress: v.optional(v.string()),
    contractAmountCents: v.optional(v.number()),
    serviceFrequency: v.optional(
      v.union(
        v.literal("one_time"),
        v.literal("weekly"),
        v.literal("biweekly"),
        v.literal("monthly"),
        v.literal("quarterly"),
        v.literal("custom"),
      ),
    ),
    startDate: v.optional(v.string()),
    renewalDate: v.optional(v.string()),
    assignedManagerId: v.optional(v.id("users")),
    assignedCleanerId: v.optional(v.id("users")),
    assignedTeamId: v.optional(v.id("teams")),
    propertyConditionCheckOverride: v.optional(v.union(
      v.literal("company_default"), v.literal("required"), v.literal("not_required")
    )),
    status: v.union(
      v.literal("active"),
      v.literal("paused"),
      v.literal("ended"),
    ),
    notes: v.optional(v.string()),
    lifecycleHistory: v.optional(
      v.array(
        v.object({
          type: v.union(
            v.literal("paused"),
            v.literal("resumed"),
            v.literal("ended"),
          ),
          occurredAt: v.number(),
          actorId: v.id("users"),
          actorName: v.string(),
          actorRole: v.union(v.literal("owner"), v.literal("manager")),
          reason: v.optional(v.string()),
          notes: v.optional(v.string()),
        }),
      ),
    ),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_companyId", ["companyId"])
    .index("by_companyId_clientRelationshipId_updatedAt", [
      "companyId",
      "clientRelationshipId",
      "updatedAt",
    ])
    .index("by_sourceProposalId", ["sourceProposalId"])
    .index("by_clientRequestId", ["clientRequestId"])
    .index("by_companyId_status", ["companyId", "status"]),

  commercialSchedules: defineTable({
    recurringServiceContextId: v.optional(v.id("recurringServiceContexts")),
    companyId: v.id("companies"),
    commercialAccountId: v.id("commercialAccounts"),
    propertyId: v.optional(v.id("properties")),
    title: v.string(),
    status: v.union(
      v.literal("active"),
      v.literal("paused"),
      v.literal("ended"),
    ),
    frequency: v.union(
      v.literal("daily"),
      v.literal("weekly"),
      v.literal("biweekly"),
      v.literal("monthly"),
      v.literal("custom"),
    ),
    daysOfWeek: v.optional(v.array(v.number())),
    dayOfMonth: v.optional(v.number()),
    startDate: v.optional(v.string()),
    endDate: v.optional(v.string()),
    defaultStartTime: v.optional(v.string()),
    defaultDueTime: v.optional(v.string()),
    assignedCleanerId: v.optional(v.id("users")),
    assignedManagerId: v.optional(v.id("users")),
    assignedTeamId: v.optional(v.id("teams")),
    notes: v.optional(v.string()),
    sourceProposalId: v.optional(v.id("proposals")),
    acceptedProposalAddOnSnapshots: v.optional(
      v.array(
        v.object({
          snapshotId: v.string(),
          sourceProposalId: v.id("proposals"),
          sourceProposalLineItemId: v.string(),
          originalSourceType: v.union(
            v.literal("request_snapshot"),
            v.literal("catalog"),
            v.literal("custom"),
          ),
          sourceClientRequestId: v.optional(v.id("clientRequests")),
          sourceCompanyAddOnId: v.optional(v.id("companyAddOns")),
          name: v.string(),
          pricingMethod: v.union(
            v.literal("flat"),
            v.literal("starting_at"),
            v.literal("per_unit"),
          ),
          unitPriceCents: v.number(),
          unitLabel: v.optional(v.string()),
          quantity: v.optional(v.number()),
          finalizedPriceCents: v.optional(v.number()),
          lineTotalCents: v.number(),
          billingCadence: v.union(v.literal("one_time"), v.literal("monthly")),
          executionApplicability: v.union(
            v.literal("every_job"),
            v.literal("first_job"),
          ),
        }),
      ),
    ),
    firstJobAddOnTargetDate: v.optional(v.string()),
    firstJobAddOnsAppliedAt: v.optional(v.number()),
    firstJobAddOnsAppliedToJobId: v.optional(v.id("jobs")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_company", ["companyId"])
    .index("by_commercialAccount", ["commercialAccountId"])
    .index("by_property", ["propertyId"])
    .index("by_companyId_propertyId", ["companyId", "propertyId"]),

  servicePriceOffers: defineTable({
    companyId: v.id("companies"),
    clientRelationshipId: v.id("clientRelationships"),
    clientRequestId: v.optional(v.id("clientRequests")),
    jobId: v.optional(v.id("jobs")),
    version: v.number(),
    source: v.union(v.literal("direct_quote"), v.literal("post_service_quote")),
    snapshot: v.object({ baseChargeCents: v.number(), addOns: v.array(v.object({ snapshotId: v.string(), name: v.string(), amountCents: v.number(), quantity: v.optional(v.number()), unitLabel: v.optional(v.string()) })), totalCents: v.number(), currency: v.literal("usd"), createdAt: v.number() }),
    status: v.union(v.literal("issued"), v.literal("accepted"), v.literal("declined"), v.literal("superseded")),
    createdByUserId: v.id("users"),
    createdAt: v.number(),
    respondedAt: v.optional(v.number()),
    acceptedByClientUserId: v.optional(v.id("clientUsers")),
    outsideRecordedByUserId: v.optional(v.id("users")),
    outsideEvidenceNote: v.optional(v.string()),
  })
    .index("by_request", ["clientRequestId", "version"])
    .index("by_job", ["jobId", "version"])
    .index("by_company", ["companyId"]),

  invoices: defineTable({
    recurringAdmissionVersion: v.optional(v.literal(1)),
    recurringSource: v.optional(recurringInvoiceSource),
    guestDeliveryId: v.optional(v.id("transactionalDocumentDeliveryAttempts")),
    guestRevision: v.optional(v.number()),
    guestRevokedAt: v.optional(v.number()),
    guestRevokedBy: v.optional(v.id("users")),
    companyId: v.id("companies"),
    invoiceType: v.optional(v.union(v.literal("commercial"), v.literal("job"), v.literal("recurring"))),
    clientRelationshipId: v.optional(v.id("clientRelationships")),
    commercialAccountId: v.optional(v.id("commercialAccounts")),
    sourceJobId: v.optional(v.id("jobs")),
    paymentDueDays: v.optional(v.number()),
    jobPricingSnapshot: v.optional(v.object({
      baseChargeCents: v.number(),
      addOns: v.array(v.object({ snapshotId: v.string(), name: v.string(), amountCents: v.number(), quantity: v.optional(v.number()), unitLabel: v.optional(v.string()) })),
      totalCents: v.number(), currency: v.literal("usd"), pricingRevision: v.number(),
      pricingSource: v.union(v.literal("direct_quote"), v.literal("post_service_quote"), v.literal("accepted_proposal")),
      consentSource: v.union(v.literal("client_in_app"), v.literal("owner_reported_outside")),
      consentAcceptedAt: v.number(), consentClientUserId: v.optional(v.id("clientUsers")),
      consentRecordedByUserId: v.optional(v.id("users")),
      offerId: v.optional(v.id("servicePriceOffers")), proposalIssueId: v.optional(v.id("proposalIssues")),
    })),
    billToSnapshot: v.optional(v.object({ displayName: v.string(), email: v.optional(v.string()) })),
    serviceSnapshot: v.optional(v.object({ scheduledDate: v.string(), jobType: v.string(), locationName: v.optional(v.string()), address: v.optional(v.string()) })),
    title: v.string(),
    invoiceNumber: v.string(),
    status: v.union(
      v.literal("draft"),
      v.literal("issued"),
      v.literal("paid"),
      v.literal("void"),
    ),
    billingStartDate: v.optional(v.string()),
    billingEndDate: v.optional(v.string()),
    issueDate: v.optional(v.string()),
    dueDate: v.optional(v.string()),
    subtotalCents: v.number(),
    baseSubtotalCents: v.optional(v.number()),
    addOnSubtotalCents: v.optional(v.number()),
    sourceProposalId: v.optional(v.id("proposals")),
    addOnLineItems: v.optional(
      v.array(
        v.object({
          snapshotId: v.string(),
          sourceProposalId: v.id("proposals"),
          sourceProposalLineItemId: v.string(),
          name: v.string(),
          pricingMethod: v.union(
            v.literal("flat"),
            v.literal("starting_at"),
            v.literal("per_unit"),
          ),
          unitPriceCents: v.number(),
          unitLabel: v.optional(v.string()),
          quantity: v.optional(v.number()),
          finalizedPriceCents: v.optional(v.number()),
          billingCadence: v.union(v.literal("one_time"), v.literal("monthly")),
          lineTotalCents: v.number(),
        }),
      ),
    ),
    taxCents: v.number(),
    totalCents: v.number(),
    jobIds: v.array(v.id("jobs")),
    notes: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
    issuedAt: v.optional(v.number()),
    paidAt: v.optional(v.number()),
    voidedAt: v.optional(v.number()),
    sentAt: v.optional(v.number()),
    stripeCheckoutSessionId: v.optional(v.string()),
    stripePaymentIntentId: v.optional(v.string()),
    paymentSource: v.optional(v.union(v.literal("online"), v.literal("outside"))),
    paidRecordedByUserId: v.optional(v.id("users")),
    canonicalPaymentAttemptId: v.optional(v.id("invoicePaymentAttempts")),
    latestEmailAttemptId: v.optional(v.id("transactionalDocumentDeliveryAttempts")),
  })
    .index("by_company", ["companyId"])
    .index("by_companyId_clientRelationshipId_updatedAt", [
      "companyId",
      "clientRelationshipId",
      "updatedAt",
    ])
    .index("by_commercialAccount", ["commercialAccountId"])
    .index("by_companyId_sourceJobId", ["companyId", "sourceJobId"])
    .index("by_status", ["status"]),

  invoicePaymentAttempts: defineTable({
    guestReturn: v.optional(v.boolean()),
    guestAccessRevision: v.optional(v.number()),
    guestRecipientRevision: v.optional(v.number()),
    expirationRequested: v.optional(v.boolean()),
    companyId: v.id("companies"), invoiceId: v.id("invoices"), invoiceType: v.union(v.literal("commercial"), v.literal("job"), v.literal("recurring")),
    clientRelationshipId: v.id("clientRelationships"), amountCents: v.number(), currency: v.literal("usd"),
    chargeModel: v.optional(v.union(v.literal("destination"), v.literal("direct"))),
    connectedStripeAccountId: v.optional(v.string()),
    destinationStripeAccountId: v.optional(v.string()), platformFeeCents: v.number(),
    status: v.union(v.literal("creating"), v.literal("open"), v.literal("paid"), v.literal("failed"), v.literal("expired"), v.literal("reconciliation_required")),
    stripeCheckoutSessionId: v.optional(v.string()), stripeCheckoutUrl: v.optional(v.string()), stripePaymentIntentId: v.optional(v.string()),
    exceptionReason: v.optional(v.string()), createdAt: v.number(), updatedAt: v.number(), completedAt: v.optional(v.number()),
  }).index("by_invoiceId", ["invoiceId"]).index("by_stripeCheckoutSessionId", ["stripeCheckoutSessionId"]).index("by_companyId", ["companyId"]).index("by_stripePaymentIntentId", ["stripePaymentIntentId"]),

  companyConnectFlows: defineTable({
    companyId: v.id("companies"), ownerId: v.id("users"), previousAccountId: v.optional(v.string()),
    accountId: v.optional(v.string()), status: v.union(v.literal("creating"), v.literal("onboarding"), v.literal("active")),
    createdAt: v.number(), activatedAt: v.optional(v.number()),
  }).index("by_companyId", ["companyId"]),

  invoiceStripeFinancialEvents: defineTable({
    stripeEventId: v.string(), eventType: v.string(), objectId: v.string(), paymentIntentId: v.optional(v.string()),
    eventAccount: v.optional(v.string()), source: v.string(), attemptId: v.optional(v.id("invoicePaymentAttempts")),
    contextValid: v.boolean(), createdAt: v.number(),
  }).index("by_stripeEventId", ["stripeEventId"]).index("by_attemptId", ["attemptId"]),

  invoicePaymentExceptions: defineTable({
    stripeCheckoutSessionId: v.string(), stripePaymentIntentId: v.optional(v.string()),
    invoiceIdCandidate: v.optional(v.string()), companyIdCandidate: v.optional(v.string()), reason: v.string(),
    amountCents: v.optional(v.number()), currency: v.optional(v.string()), createdAt: v.number(),
  }).index("by_stripeCheckoutSessionId", ["stripeCheckoutSessionId"]).index("by_invoiceIdCandidate", ["invoiceIdCandidate"]),

  clientRequests: defineTable({
    guidedIntake: v.optional(guidedSnapshot),
    requestedServiceSnapshot: v.optional(serviceSnapshot),
    publicSubmissionKey: v.optional(v.string()),
    publicSubmissionIdentity: v.optional(v.string()),
    companyId: v.id("companies"),
    clientRelationshipId: v.optional(v.id("clientRelationships")),
    currentPriceOfferId: v.optional(v.id("servicePriceOffers")),
    createdAt: v.number(),
    status: v.union(
      v.literal("new"),
      v.literal("accepted"),
      v.literal("declined"),
      v.literal("converted"),
      v.literal("contacted"),
      v.literal("archived"),
    ),
    contactedAt: v.optional(v.number()),
    archivedAt: v.optional(v.number()),
    declinedAt: v.optional(v.number()),
    clientFacingDecisionNote: v.optional(v.string()),
    declinedByUserId: v.optional(v.id("users")),
    requesterName: v.string(),
    requesterEmail: v.string(),
    requesterPhone: v.optional(v.string()),
    propertySnapshot: v.object({
      name: v.optional(v.string()),
      address: v.optional(v.string()),
      notes: v.optional(v.string()),
    }),
    requestedDate: v.optional(v.string()),
    requestedStart: v.optional(v.string()),
    requestedEnd: v.optional(v.string()),
    timeWindow: v.optional(v.string()),
    notes: v.optional(v.string()),
    requestedService: v.optional(v.string()),
    requestedAddOnSnapshots: v.optional(
      v.array(
        v.object({
          sourceCompanyAddOnId: v.id("companyAddOns"),
          name: v.string(),
          pricingMethod: v.union(
            v.literal("flat"),
            v.literal("starting_at"),
            v.literal("per_unit"),
          ),
          priceCents: v.number(),
          unitLabel: v.optional(v.string()),
          quantity: v.optional(v.number()),
        }),
      ),
    ),
    source: v.union(
      v.literal("public_link"),
      v.literal("manual"),
      v.literal("authenticated_client"),
    ),
    originClientUserId: v.optional(v.id("clientUsers")),
    idempotencyKey: v.optional(v.string()),
    leadType: v.optional(
      v.union(
        v.literal("booking_request"),
        v.literal("residential"),
        v.literal("str_airbnb"),
        v.literal("commercial"),
        v.literal("move_out"),
        v.literal("post_construction"),
        v.literal("other"),
      ),
    ),
    propertyId: v.optional(v.id("properties")),
    commercialAccountId: v.optional(v.id("commercialAccounts")),
    // Client portal fields
    portalToken: v.optional(v.string()),
    portalEnabled: v.optional(v.boolean()),
    clientNotes: v.optional(v.string()),
    updatedByClientAt: v.optional(v.number()),
    // Lead pipeline (CRM v1)
    leadStage: v.optional(
      v.union(
        v.literal("new"),
        v.literal("contacted"),
        v.literal("walkthrough_scheduled"),
        v.literal("proposal_needed"),
        v.literal("proposal_sent"),
        v.literal("negotiating"),
        v.literal("accepted"),
        v.literal("declined"),
        v.literal("converted"),
        v.literal("quoted"),
        v.literal("won"),
        v.literal("lost"),
      ),
    ),
    leadNotes: v.optional(v.string()),
    nextFollowUpAt: v.optional(v.number()),
    lastStageChangedAt: v.optional(v.number()),
    businessName: v.optional(v.string()),
    businessContactTitle: v.optional(v.string()),
    businessWebsite: v.optional(v.string()),
    estimatedContractValueCents: v.optional(v.number()),
    estimatedFrequency: v.optional(
      v.union(
        v.literal("one_time"),
        v.literal("weekly"),
        v.literal("biweekly"),
        v.literal("monthly"),
        v.literal("quarterly"),
        v.literal("custom"),
      ),
    ),
    estimatedFrequencyNotes: v.optional(v.string()),
    createdByUserId: v.optional(v.id("users")),
  })
    .index("by_companyId", ["companyId"])
    .index("by_companyId_clientRelationshipId_createdAt", [
      "companyId",
      "clientRelationshipId",
      "createdAt",
    ])
    .index("by_companyId_publicSubmissionKey", ["companyId", "publicSubmissionKey"])
    .index("by_originClientUserId_idempotencyKey", [
      "originClientUserId",
      "idempotencyKey",
    ])
    .index("by_companyId_status", ["companyId", "status"])
    .index("by_portalToken", ["portalToken"]),

  clientRequestScheduleProposals: defineTable({
    companyId: v.id("companies"),
    clientRequestId: v.id("clientRequests"),
    clientRelationshipId: v.id("clientRelationships"),
    proposedDate: v.string(),
    proposedStartTime: v.string(),
    durationMinutes: v.number(),
    jobType: v.union(
      v.literal("standard"),
      v.literal("deep_clean"),
      v.literal("turnover"),
      v.literal("move_in_out"),
      v.literal("maintenance"),
      v.literal("post_construction"),
    ),
    clientNote: v.optional(v.string()),
    status: v.union(
      v.literal("pending"),
      v.literal("accepted"),
      v.literal("declined"),
      v.literal("replaced"),
      v.literal("withdrawn"),
      v.literal("expired"),
    ),
    createdByUserId: v.id("users"),
    createdAt: v.number(),
    respondedAt: v.optional(v.number()),
    acceptedAt: v.optional(v.number()),
    declinedAt: v.optional(v.number()),
    replacedAt: v.optional(v.number()),
    withdrawnAt: v.optional(v.number()),
    expiresAt: v.optional(v.number()),
    resultingJobId: v.optional(v.id("jobs")),
  })
    .index("by_companyId", ["companyId"])
    .index("by_clientRequestId_createdAt", ["clientRequestId", "createdAt"])
    .index("by_clientRequestId_status", ["clientRequestId", "status"])
    .index("by_companyId_status", ["companyId", "status"]),

  // Manuals Library (v1)
  manuals: defineTable({
    title: v.string(),
    description: v.optional(v.string()),
    category: v.union(
      v.literal("cleaner"),
      v.literal("owner"),
      v.literal("app"),
    ),
    roleVisibility: v.union(
      v.literal("cleaner"),
      v.literal("owner"),
      v.literal("both"),
    ),
    blobKey: v.string(),
    createdAt: v.number(),
  }).index("by_roleVisibility", ["roleVisibility"]),

  companyReviewLinks: defineTable({ ...displayFields, companyId: v.id("companies"), publicId: v.string(), enabled: v.boolean(), createdAt: v.number() })
    .index("by_companyId", ["companyId"]).index("by_publicId", ["publicId"]),

  // Client Feedback (all collection paths; legacy rows retain their request ownership)
  clientFeedback: defineTable({
    ...feedbackConsentFields,
    clientRequestId: v.optional(v.id("clientRequests")),
    companyId: v.optional(v.id("companies")),
    source: v.optional(feedbackSource),
    clientRelationshipId: v.optional(v.id("clientRelationships")),
    authenticatedClientUserId: v.optional(v.id("clientUsers")),
    jobId: v.optional(v.id("jobs")),
    verification: v.optional(v.union(v.literal("unverified"), v.literal("approved_service"))),
    submissionKey: v.optional(v.string()),
    submissionFingerprint: v.optional(v.string()),
    createdAt: v.number(),
    rating: v.number(),
    comment: v.optional(v.string()),
    contactName: v.optional(v.string()),
    contactEmail: v.optional(v.string()),
    status: v.union(v.literal("new"), v.literal("reviewed")),
    featuredOnSite: v.optional(v.boolean()),
  })
    .index("by_clientRequestId", ["clientRequestId"])
    .index("by_clientRequestId_createdAt", ["clientRequestId", "createdAt"])
    .index("by_status_createdAt", ["status", "createdAt"])
    .index("by_clientRequestId_status_featuredOnSite_createdAt", [
      "clientRequestId", "status", "featuredOnSite", "createdAt",
    ])
    .index("by_request_status_featured_consent_createdAt", [
      "clientRequestId", "status", "featuredOnSite", "publicationConsent", "createdAt",
    ])
    .index("by_request_company_createdAt", ["clientRequestId", "companyId", "createdAt"])
    .index("by_request_company_status_createdAt", ["clientRequestId", "companyId", "status", "createdAt"])
    .index("by_company_createdAt", ["companyId", "createdAt"])
    .index("by_company_source_createdAt", ["companyId", "source", "createdAt"])
    .index("by_company_status_createdAt", ["companyId", "status", "createdAt"])
    .index("by_company_source_status_createdAt", ["companyId", "source", "status", "createdAt"])
    .index("by_company_publication_createdAt", ["companyId", "status", "featuredOnSite", "publicationConsent", "createdAt"])
    .index("by_job_reviewer", ["jobId", "authenticatedClientUserId"])
    .index("by_company_submission", ["companyId", "submissionKey"])
    .index("by_company_fingerprint_createdAt", ["companyId", "submissionFingerprint", "createdAt"]),

  // Cleaner Availability (weekly recurring)
  cleanerAvailability: defineTable({
    cleanerId: v.id("users"),
    dayOfWeek: v.number(), // 0=Sunday .. 6=Saturday
    startMinutes: v.number(), // 0-1439
    endMinutes: v.number(), // 0-1439
    enabled: v.boolean(),
  }).index("by_cleanerId_dayOfWeek", ["cleanerId", "dayOfWeek"]),

  // Cleaner Availability Overrides (date-level)
  cleanerAvailabilityOverrides: defineTable({
    cleanerId: v.id("users"),
    date: v.string(), // "YYYY-MM-DD"
    unavailable: v.boolean(),
  }).index("by_cleanerId_date", ["cleanerId", "date"]),

  // Cleaner Payments (owner to cleaner, per-job)
  cleanerPayments: defineTable({
    companyId: v.id("companies"),
    jobId: v.id("jobs"),
    cleanerUserId: v.id("users"),
    amountCents: v.optional(v.number()),
    method: v.optional(v.union(v.literal("in_app"), v.literal("outside_app"))),
    status: v.union(
      v.literal("OPEN"),
      v.literal("PAID"),
      v.literal("CANCELED"),
    ),
    createdAt: v.number(),
    paidAt: v.optional(v.number()),
    paidByUserId: v.optional(v.id("users")),
    stripeCheckoutSessionId: v.optional(v.string()),
    stripePaymentIntentId: v.optional(v.string()),
    stripeTransferId: v.optional(v.string()),
  })
    .index("by_jobId", ["jobId"])
    .index("by_companyId", ["companyId"])
    .index("by_cleanerUserId", ["cleanerUserId"]),

  // Cleaner Payment / Job join table (batch support)
  cleanerPaymentJobs: defineTable({
    cleanerPaymentId: v.id("cleanerPayments"),
    jobId: v.id("jobs"),
    amountCents: v.optional(v.number()), // per-job line item amount at time of batch
  })
    .index("by_cleanerPaymentId", ["cleanerPaymentId"])
    .index("by_jobId", ["jobId"]),

  // Owner-to-Owner Settlements (shared job payments)
  companySettlements: defineTable({
    fromCompanyId: v.id("companies"),
    toCompanyId: v.id("companies"),
    originalJobId: v.id("jobs"),
    sharedJobId: v.optional(v.id("sharedJobs")),
    amountCents: v.number(),
    currency: v.string(),
    status: v.union(v.literal("open"), v.literal("paid"), v.literal("void")),
    createdAt: v.number(),
    updatedAt: v.number(),
    paidAt: v.optional(v.number()),
    paidByUserId: v.optional(v.id("users")),
    paidMethod: v.optional(v.string()),
    note: v.optional(v.string()),
    // Stripe settlement payment fields
    stripeCheckoutSessionId: v.optional(v.string()),
    stripePaymentIntentId: v.optional(v.string()),
    stripeApplicationFeeCents: v.optional(v.number()),
    stripeDestinationAccountId: v.optional(v.string()),
    stripeReceiptUrl: v.optional(v.string()),
  })
    .index("by_fromCompany_status", ["fromCompanyId", "status"])
    .index("by_toCompany_status", ["toCompanyId", "status"])
    .index("by_originalJobId", ["originalJobId"]),

  // Settlement Batches (batch pay multiple settlements to same partner)
  settlementBatches: defineTable({
    fromCompanyId: v.id("companies"),
    toCompanyId: v.id("companies"),
    totalAmountCents: v.number(),
    currency: v.string(),
    status: v.union(
      v.literal("OPEN"),
      v.literal("PAID"),
      v.literal("CANCELED"),
    ),
    createdAt: v.number(),
    paidAt: v.optional(v.number()),
    paidByUserId: v.optional(v.id("users")),
    paidMethod: v.optional(v.string()),
    stripeCheckoutSessionId: v.optional(v.string()),
    stripePaymentIntentId: v.optional(v.string()),
  })
    .index("by_fromCompanyId", ["fromCompanyId"])
    .index("by_toCompanyId", ["toCompanyId"]),

  // Settlement Batch / Settlement join table
  settlementBatchItems: defineTable({
    batchId: v.id("settlementBatches"),
    settlementId: v.id("companySettlements"),
  })
    .index("by_batchId", ["batchId"])
    .index("by_settlementId", ["settlementId"]),

  // Manager Inspections (QA house checks)
  managerInspections: defineTable({
    kind: v.optional(v.literal("formal")),
    formal: v.optional(formalInspection),
    jobId: v.id("jobs"),
    companyId: v.id("companies"),
    managerId: v.id("users"),
    readinessScore: v.optional(v.number()), // Legacy numerical readiness only; formal results have no score.
    notes: v.optional(v.string()),
    severity: v.union(
      v.literal("none"),
      v.literal("low"),
      v.literal("medium"),
      v.literal("high"),
      v.literal("critical"),
    ),
    issues: v.optional(v.array(v.string())),
    photoStorageIds: v.optional(v.array(v.id("_storage"))),
    createdAt: v.number(),
  })
    .index("by_jobId", ["jobId"])
    .index("by_jobId_kind", ["jobId", "kind"])
    .index("by_companyId_kind_createdAt", ["companyId", "kind", "createdAt"])
    .index("by_companyId_createdAt", ["companyId", "createdAt"]),

  // Inventory Templates (Sprint 2)
  ...qualityTables,
  inventoryTemplates: defineTable({
    companyId: v.id("companies"),
    name: v.string(),
    items: v.array(
      v.object({
        name: v.string(),
        category: v.string(),
        parLevel: v.number(),
        required: v.boolean(),
        restockResponsibility: v.optional(v.string()),
        notes: v.optional(v.string()),
      }),
    ),
    isDefault: v.optional(v.boolean()),
    createdAt: v.number(),
  }).index("by_companyId", ["companyId"]),

  // Rate Limits (server-side sliding window)
  rateLimits: defineTable({
    key: v.string(),
    windowStartMs: v.number(),
    count: v.number(),
  }).index("by_key", ["key"]),

  // One durable record per public Checkout Session. Provisioning and this
  // completion marker are committed in the same mutation.
  checkoutProvisioning: defineTable({
    stripeCheckoutSessionId: v.string(),
    stripeCustomerId: v.string(),
    stripeSubscriptionId: v.optional(v.string()),
    companyId: v.id("companies"),
    ownerUserId: v.id("users"),
    completedAt: v.number(),
  })
    .index("by_companyId", ["companyId"])
    .index("by_stripeCheckoutSessionId", ["stripeCheckoutSessionId"])
    .index("by_stripeCustomerId", ["stripeCustomerId"]),

  // Stripe may deliver the same signed event repeatedly. This ledger makes
  // completed events a no-op while allowing failed/stale attempts to retry.
  stripeWebhookEvents: defineTable({
    stripeEventId: v.string(),
    eventType: v.string(),
    status: v.union(
      v.literal("processing"),
      v.literal("completed"),
      v.literal("failed"),
    ),
    attempts: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
    completedAt: v.optional(v.number()),
  }).index("by_stripeEventId", ["stripeEventId"]),

  // Calendar Sync (iCal feed integration)

  calendarConnections: defineTable({
    companyId: v.id("companies"),
    propertyId: v.id("properties"),
    platform: v.union(
      v.literal("airbnb"),
      v.literal("vrbo"),
      v.literal("other"),
    ),
    icalUrl: v.string(),
    // Binds owner decisions to the feed source without duplicating its URL.
    feedRevision: v.optional(v.number()),
    label: v.optional(v.string()),
    enabled: v.boolean(),
    lastSyncAt: v.optional(v.number()),
    // Last valid feed check, including non-authoritative empty responses.
    // lastSyncAt remains the last authoritative reconciliation time.
    lastCheckedAt: v.optional(v.number()),
    lastSyncStatus: v.union(
      v.literal("success"),
      v.literal("error"),
      v.literal("pending"),
      v.literal("empty"),
    ),
    lastSyncError: v.optional(v.string()),
    // ISO date string - reservations with checkOut <= this date are skipped
    // on first sync to prevent historical job creation
    initialSyncCutoff: v.string(),
    consecutiveErrors: v.number(),
    // Pending leases start at their planned execution time; running leases at
    // their one-time claim. Missing phase denotes an older in-flight attempt.
    syncAttempt: v.optional(v.object({
      id: v.string(), chargedAt: v.number(),
      phase: v.optional(v.union(v.literal("pending"), v.literal("running"))),
      scheduledFunctionId: v.optional(v.id("_scheduled_functions")),
    })),
    syncCooldownUntil: v.optional(v.number()),
    subscriptionSuspendedAt: v.optional(v.number()),
    subscriptionGenerationNotBefore: v.optional(v.string()),
    createdAt: v.number(),
    createdBy: v.id("users"),
  })
    .index("by_companyId", ["companyId"])
    .index("by_propertyId", ["propertyId"])
    .index("by_enabled", ["enabled"]),

  calendarReservations: defineTable({
    companyId: v.id("companies"),
    connectionId: v.id("calendarConnections"),
    propertyId: v.id("properties"),
    externalUid: v.string(),
    summary: v.optional(v.string()),
    checkIn: v.string(),
    checkOut: v.string(),
    dtStamp: v.optional(v.string()),
    rawHash: v.string(),
    eventVersion: v.optional(v.string()),
    eventMetadata: v.optional(calendarEventMetadata),
    classification: v.optional(calendarClassification),
    status: v.union(v.literal("active"), v.literal("cancelled")),
    linkedJobId: v.optional(v.id("jobs")),
    firstSeenAt: v.number(),
    lastSeenAt: v.number(),
    cancelledAt: v.optional(v.number()),
    // Absence is review evidence, never cancellation evidence. Closed episodes
    // remain in auditLog rather than an unbounded history array on this row.
    missing: v.optional(v.object({
      episodeId: v.string(),
      firstMissingAt: v.number(),
      lastMissingAt: v.number(),
      observations: v.number(),
      acknowledgedAt: v.optional(v.number()),
      acknowledgedBy: v.optional(v.id("users")),
    })),
    cancellationEvidence: v.optional(v.object({
      source: v.literal("ical_status_cancelled"),
      observedAt: v.number(),
      attemptId: v.string(),
    })),
    // Flags for owner review (set by sync processor, not auto-acted upon)
    jobCreationSkipped: v.optional(v.boolean()),
    skipReason: v.optional(v.string()),
    dateConflict: v.optional(v.boolean()),
    originalCheckOut: v.optional(v.string()),
    cancellationFlagged: v.optional(v.boolean()),
  })
    .index("by_connectionId", ["connectionId"])
    .index("by_connectionId_externalUid", ["connectionId", "externalUid"])
    .index("by_propertyId", ["propertyId"])
    .index("by_linkedJobId", ["linkedJobId"])
    .index("by_externalUid", ["externalUid"])
    .index("by_companyId_status", ["companyId", "status"]),

  calendarSyncLogs: defineTable({
    connectionId: v.id("calendarConnections"),
    companyId: v.id("companies"),
    syncedAt: v.number(),
    status: v.union(v.literal("success"), v.literal("error"), v.literal("empty")),
    eventsFound: v.number(),
    reservationsCreated: v.number(),
    reservationsMissing: v.optional(v.number()),
    reservationsCancelled: v.optional(v.number()),
    errorMessage: v.optional(v.string()),
  }).index("by_connectionId", ["connectionId"]),

  jobAutomationRules: defineTable({
    companyId: v.id("companies"),
    propertyId: v.id("properties"),
    enabled: v.boolean(),
    jobType: v.string(),
    defaultDurationMinutes: v.number(),
    // Maps to jobs.startTime - the time-of-day the job should begin.
    // System default is "16:00". Empty string means owner wants it blank.
    defaultStartTime: v.optional(v.string()),
  })
    .index("by_companyId", ["companyId"])
    .index("by_propertyId", ["propertyId"]),
});
