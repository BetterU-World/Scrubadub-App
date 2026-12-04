# Phase 3 registered write/action inventory

Companion to [Phase 3 policy](subscription-reliability-v1-phase3.md). Inventory captured before enforcement from registered mutation/action declarations; names are exact. Multiple classes indicate branches, not blanket permission. Read-only queries and shared final helpers are mapped in the policy report.

Classes: **1** block new operations; **2** retained historical/security; **3** verified existing execution; **4** verified financial obligation; **5** billing/platform/internal maintenance; **6** explicit policy resolution (contained). All classes retain existing tenant/session/capability checks.


## `convex/actions/affiliateStripeConnect.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `getOrCreateAffiliateStripeAccount` | 4/2 | Merchant/recipient onboarding, ownership and financial recovery retain existing authorization; cannot create operational jobs or commitments. |
| `createAffiliateStripeAccountLink` | 4/2 | Merchant/recipient onboarding, ownership and financial recovery retain existing authorization; cannot create operational jobs or commitments. |

## `convex/actions/billing.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `createCheckoutSession` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `createBillingPortalSession` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `cancelAutomaticRenewal` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `reconcileCustomerSubscription` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `reconcileSubscriptions` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |

## `convex/actions/calendarSync.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `syncConnection` | 1/5 | Calendar admission, queued/final-result and final-insert checks; diagnostics/failure recording remain maintenance. Owner classification reaches the same final-insert helper. |

## `convex/actions/cleanerPayments.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `createCleanerPaymentCheckout` | 4 | Worker new terms/review require source-job proof; existing immutable obligations support corrections/settlement/reversal. Partner proposals/positive acceptance check both tenants; governing accepted obligations retain fulfillment/ledger controls. Retired financial endpoints remain tombstones. |

## `convex/actions/cleanerStripeConnect.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `createCleanerStripeAccountLink` | 4/2 | Merchant/recipient onboarding, ownership and financial recovery retain existing authorization; cannot create operational jobs or commitments. |

## `convex/actions/companyStripeConnect.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `ensureCompanyStripeConnectAccount` | 4/2 | Merchant/recipient onboarding, ownership and financial recovery retain existing authorization; cannot create operational jobs or commitments. |
| `createCompanyStripeAccountLink` | 4/2 | Merchant/recipient onboarding, ownership and financial recovery retain existing authorization; cannot create operational jobs or commitments. |
| `refreshCompanyStripeConnectStatus` | 4/2 | Merchant/recipient onboarding, ownership and financial recovery retain existing authorization; cannot create operational jobs or commitments. |
| `createCompanyStripeTestCheckout` | 4/2 | Merchant/recipient onboarding, ownership and financial recovery retain existing authorization; cannot create operational jobs or commitments. |

## `convex/actions/contactForm.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `submitContactForm` | 5 | Existing isolated QA/platform acquisition subsystem, outside subscription tenant operations. Existing environment/fixture/auth boundaries retained; not exercised against production. |

## `convex/actions/emailNotifications.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `sendJobAssigned` | 1/2/5 | Assignment beginSend rechecks tenant eligibility before provider call; cross-tenant shared invitation rechecks both companies. Existing completion/approval/security mail retains original authorization; no mail was sent for validation. |
| `sendJobCompleted` | 1/2/5 | Assignment beginSend rechecks tenant eligibility before provider call; cross-tenant shared invitation rechecks both companies. Existing completion/approval/security mail retains original authorization; no mail was sent for validation. |
| `sendJobApproved` | 1/2/5 | Assignment beginSend rechecks tenant eligibility before provider call; cross-tenant shared invitation rechecks both companies. Existing completion/approval/security mail retains original authorization; no mail was sent for validation. |
| `sendStripeConnectInvite` | 1/2/5 | Assignment beginSend rechecks tenant eligibility before provider call; cross-tenant shared invitation rechecks both companies. Existing completion/approval/security mail retains original authorization; no mail was sent for validation. |
| `sendPasswordReset` | 1/2/5 | Assignment beginSend rechecks tenant eligibility before provider call; cross-tenant shared invitation rechecks both companies. Existing completion/approval/security mail retains original authorization; no mail was sent for validation. |
| `sendClientPasswordReset` | 1/2/5 | Assignment beginSend rechecks tenant eligibility before provider call; cross-tenant shared invitation rechecks both companies. Existing completion/approval/security mail retains original authorization; no mail was sent for validation. |
| `sendAffiliateInvite` | 1/2/5 | Assignment beginSend rechecks tenant eligibility before provider call; cross-tenant shared invitation rechecks both companies. Existing completion/approval/security mail retains original authorization; no mail was sent for validation. |
| `sendPartnerInvite` | 1/2/5 | Assignment beginSend rechecks tenant eligibility before provider call; cross-tenant shared invitation rechecks both companies. Existing completion/approval/security mail retains original authorization; no mail was sent for validation. |
| `sendPartnerSharedJob` | 1/2/5 | Assignment beginSend rechecks tenant eligibility before provider call; cross-tenant shared invitation rechecks both companies. Existing completion/approval/security mail retains original authorization; no mail was sent for validation. |
| `sendInvite` | 1/2/5 | Assignment beginSend rechecks tenant eligibility before provider call; cross-tenant shared invitation rechecks both companies. Existing completion/approval/security mail retains original authorization; no mail was sent for validation. |
| `sendClientInvite` | 1/2/5 | Assignment beginSend rechecks tenant eligibility before provider call; cross-tenant shared invitation rechecks both companies. Existing completion/approval/security mail retains original authorization; no mail was sent for validation. |

## `convex/actions/manuals.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `getManualSignedUrl` | 2/5 | Existing timer safety closure, decline resolution, personal onboarding preferences, notification acknowledgments, authorized manual/storage validation or maintenance; no operational entitlement grant. |

## `convex/actions/publicBilling.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `createPublicCheckoutSession` | 5 | Existing internal/platform maintenance; no subscription-work exception introduced. |
| `completePublicSetup` | 5 | Existing internal/platform maintenance; no subscription-work exception introduced. |

## `convex/actions/settlements.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `createSettlementPayCheckout` | 4 | Worker new terms/review require source-job proof; existing immutable obligations support corrections/settlement/reversal. Partner proposals/positive acceptance check both tenants; governing accepted obligations retain fulfillment/ledger controls. Retired financial endpoints remain tombstones. |
| `createSettlementBatchCheckout` | 4 | Worker new terms/review require source-job proof; existing immutable obligations support corrections/settlement/reversal. Partner proposals/positive acceptance check both tenants; governing accepted obligations retain fulfillment/ledger controls. Retired financial endpoints remain tombstones. |

## `convex/actions/stripeConnect.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `isStripeConfigured` | 4/2 | Merchant/recipient onboarding, ownership and financial recovery retain existing authorization; cannot create operational jobs or commitments. |
| `startStripeConnectOnboarding` | 4/2 | Merchant/recipient onboarding, ownership and financial recovery retain existing authorization; cannot create operational jobs or commitments. |
| `syncMyStripeConnectStatus` | 4/2 | Merchant/recipient onboarding, ownership and financial recovery retain existing authorization; cannot create operational jobs or commitments. |

## `convex/actions/stripePayouts.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `payPayoutBatchViaStripe` | 4 | Worker new terms/review require source-job proof; existing immutable obligations support corrections/settlement/reversal. Partner proposals/positive acceptance check both tenants; governing accepted obligations retain fulfillment/ledger controls. Retired financial endpoints remain tombstones. |

## `convex/actions/subscriptionNotices.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `refresh` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `scan` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `dispatch` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |

## `convex/actions/subscriptionRecovery.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `getBillingRecovery` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `closePendingCheckout` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `resumeAutomaticRenewal` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |

## `convex/adminHub.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `report` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |

## `convex/adminPresence.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `observe` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `prune` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |

## `convex/affiliateInviteActions.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `inviteAffiliate` | 4/5 | Platform affiliate/referral/payout subsystem, independent of tenant operational-work admission; existing principal and ledger controls unchanged. |
| `resendAffiliateInvite` | 4/5 | Platform affiliate/referral/payout subsystem, independent of tenant operational-work admission; existing principal and ledger controls unchanged. |

## `convex/assessmentContinuity.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `prepareDelivery` | 5 | Existing isolated QA/platform acquisition subsystem, outside subscription tenant operations. Existing environment/fixture/auth boundaries retained; not exercised against production. |
| `finishDelivery` | 5 | Existing isolated QA/platform acquisition subsystem, outside subscription tenant operations. Existing environment/fixture/auth boundaries retained; not exercised against production. |
| `openReturnLink` | 5 | Existing isolated QA/platform acquisition subsystem, outside subscription tenant operations. Existing environment/fixture/auth boundaries retained; not exercised against production. |
| `submitInterest` | 5 | Existing isolated QA/platform acquisition subsystem, outside subscription tenant operations. Existing environment/fixture/auth boundaries retained; not exercised against production. |
| `recordEvent` | 5 | Existing isolated QA/platform acquisition subsystem, outside subscription tenant operations. Existing environment/fixture/auth boundaries retained; not exercised against production. |

## `convex/assessmentContinuityActions.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `requestReportLink` | 5 | Existing isolated QA/platform acquisition subsystem, outside subscription tenant operations. Existing environment/fixture/auth boundaries retained; not exercised against production. |

## `convex/assessments.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `prepare` | 5 | Existing isolated QA/platform acquisition subsystem, outside subscription tenant operations. Existing environment/fixture/auth boundaries retained; not exercised against production. |
| `start` | 5 | Existing isolated QA/platform acquisition subsystem, outside subscription tenant operations. Existing environment/fixture/auth boundaries retained; not exercised against production. |
| `attributeGiveaway` | 5 | Existing isolated QA/platform acquisition subsystem, outside subscription tenant operations. Existing environment/fixture/auth boundaries retained; not exercised against production. |
| `recover` | 5 | Existing isolated QA/platform acquisition subsystem, outside subscription tenant operations. Existing environment/fixture/auth boundaries retained; not exercised against production. |
| `saveResponse` | 5 | Existing isolated QA/platform acquisition subsystem, outside subscription tenant operations. Existing environment/fixture/auth boundaries retained; not exercised against production. |
| `complete` | 5 | Existing isolated QA/platform acquisition subsystem, outside subscription tenant operations. Existing environment/fixture/auth boundaries retained; not exercised against production. |
| `generateReport` | 5 | Existing isolated QA/platform acquisition subsystem, outside subscription tenant operations. Existing environment/fixture/auth boundaries retained; not exercised against production. |
| `generateRoadmap` | 5 | Existing isolated QA/platform acquisition subsystem, outside subscription tenant operations. Existing environment/fixture/auth boundaries retained; not exercised against production. |
| `abandon` | 5 | Existing isolated QA/platform acquisition subsystem, outside subscription tenant operations. Existing environment/fixture/auth boundaries retained; not exercised against production. |

## `convex/attachmentUploads.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `begin` | 3/1/2 | Target-scoped auth at URL issuance and consumption: admitted form/inspection work, safety reports, or blocked new operational document. Existing signed intent binding retained. |

## `convex/authActions.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `signUp` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `signIn` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `requestPasswordReset` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `resetPassword` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |

## `convex/authInternal.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `createCompany` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `createUser` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `provisionPublicCheckout` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `updatePasswordHash` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `setResetToken` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `consumeResetToken` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `rotateInviteToken` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `consumeInviteToken` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `revokeInviteToken` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `logAuditEntry` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |

## `convex/clientAuthActions.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `inviteClient` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `inviteClientFromRequest` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `getInviteInfo` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `acceptInvite` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `signIn` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `requestPasswordReset` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `resetPassword` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |

## `convex/clientAuthInternal.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `setClientResetToken` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `consumeClientResetToken` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `resolveRelationshipForRequest` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `recordRequestInvitationAudit` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `setRelationshipInvite` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `acceptRelationshipInvite` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |

## `convex/employeeActions.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `inviteCleaner` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `resendInviteEmail` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `revokeInvite` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `acceptInvite` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |

## `convex/founderNotificationActions.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `dispatch` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `checkPayment` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |

## `convex/founderNotifications.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `billing` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `tick` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `claim` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `finish` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `recordPaymentCheck` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `claimPaymentCheck` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `finishPaymentCheck` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |

## `convex/giveaways.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `enterAlternate` | 5 | Existing isolated QA/platform acquisition subsystem, outside subscription tenant operations. Existing environment/fixture/auth boundaries retained; not exercised against production. |

## `convex/invoiceActions.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `sendInvoice` | 4/2 | New invoice sources require owned approved/admitted job evidence. Existing invoice collection, delivery, payment application and authorized historical reads keep their existing invariant/merchant checks. |
| `createInvoiceCheckout` | 4/2 | New invoice sources require owned approved/admitted job evidence. Existing invoice collection, delivery, payment application and authorized historical reads keep their existing invariant/merchant checks. |
| `expireInvoiceCheckoutSessions` | 4/2 | New invoice sources require owned approved/admitted job evidence. Existing invoice collection, delivery, payment application and authorized historical reads keep their existing invariant/merchant checks. |

## `convex/invoiceDeliveryInternal.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `markSent` | 4/2 | New invoice sources require owned approved/admitted job evidence. Existing invoice collection, delivery, payment application and authorized historical reads keep their existing invariant/merchant checks. |
| `prepareEmail` | 4/2 | New invoice sources require owned approved/admitted job evidence. Existing invoice collection, delivery, payment application and authorized historical reads keep their existing invariant/merchant checks. |
| `authorizeDispatch` | 4/2 | New invoice sources require owned approved/admitted job evidence. Existing invoice collection, delivery, payment application and authorized historical reads keep their existing invariant/merchant checks. |
| `finishEmail` | 4/2 | New invoice sources require owned approved/admitted job evidence. Existing invoice collection, delivery, payment application and authorized historical reads keep their existing invariant/merchant checks. |
| `expireEmail` | 4/2 | New invoice sources require owned approved/admitted job evidence. Existing invoice collection, delivery, payment application and authorized historical reads keep their existing invariant/merchant checks. |

## `convex/invoicePaymentInternal.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `reserve` | 4/2 | New invoice sources require owned approved/admitted job evidence. Existing invoice collection, delivery, payment application and authorized historical reads keep their existing invariant/merchant checks. |
| `opened` | 4/2 | New invoice sources require owned approved/admitted job evidence. Existing invoice collection, delivery, payment application and authorized historical reads keep their existing invariant/merchant checks. |
| `markUnavailable` | 4/2 | New invoice sources require owned approved/admitted job evidence. Existing invoice collection, delivery, payment application and authorized historical reads keep their existing invariant/merchant checks. |
| `recordException` | 4/2 | New invoice sources require owned approved/admitted job evidence. Existing invoice collection, delivery, payment application and authorized historical reads keep their existing invariant/merchant checks. |
| `reconcileAttempt` | 4/2 | New invoice sources require owned approved/admitted job evidence. Existing invoice collection, delivery, payment application and authorized historical reads keep their existing invariant/merchant checks. |
| `recordFinancialEvent` | 4/2 | New invoice sources require owned approved/admitted job evidence. Existing invoice collection, delivery, payment application and authorized historical reads keep their existing invariant/merchant checks. |
| `applySuccess` | 4/2 | New invoice sources require owned approved/admitted job evidence. Existing invoice collection, delivery, payment application and authorized historical reads keep their existing invariant/merchant checks. |

## `convex/micrositeMedia.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `begin` | 1/2/5 | Authoring intent/claim/finalization guards; public delivery checks effective publication and eligibility. Existing authorized private reads, revocation, inspection result/expiry and orphan containment remain maintenance. |
| `claim` | 1/2/5 | Authoring intent/claim/finalization guards; public delivery checks effective publication and eligibility. Existing authorized private reads, revocation, inspection result/expiry and orphan containment remain maintenance. |
| `finish` | 1/2/5 | Authoring intent/claim/finalization guards; public delivery checks effective publication and eligibility. Existing authorized private reads, revocation, inspection result/expiry and orphan containment remain maintenance. |
| `release` | 1/2/5 | Authoring intent/claim/finalization guards; public delivery checks effective publication and eligibility. Existing authorized private reads, revocation, inspection result/expiry and orphan containment remain maintenance. |
| `discard` | 1/2/5 | Authoring intent/claim/finalization guards; public delivery checks effective publication and eligibility. Existing authorized private reads, revocation, inspection result/expiry and orphan containment remain maintenance. |
| `forDelivery` | 1/2/5 | Authoring intent/claim/finalization guards; public delivery checks effective publication and eligibility. Existing authorized private reads, revocation, inspection result/expiry and orphan containment remain maintenance. |
| `setDeliverySuspension` | 1/2/5 | Authoring intent/claim/finalization guards; public delivery checks effective publication and eligibility. Existing authorized private reads, revocation, inspection result/expiry and orphan containment remain maintenance. |
| `cleanup` | 1/2/5 | Authoring intent/claim/finalization guards; public delivery checks effective publication and eligibility. Existing authorized private reads, revocation, inspection result/expiry and orphan containment remain maintenance. |
| `reconcileOrphan` | 1/2/5 | Authoring intent/claim/finalization guards; public delivery checks effective publication and eligibility. Existing authorized private reads, revocation, inspection result/expiry and orphan containment remain maintenance. |

## `convex/micrositeMediaFiles.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `upload` | 1/2/5 | Authoring intent/claim/finalization guards; public delivery checks effective publication and eligibility. Existing authorized private reads, revocation, inspection result/expiry and orphan containment remain maintenance. |
| `preview` | 1/2/5 | Authoring intent/claim/finalization guards; public delivery checks effective publication and eligibility. Existing authorized private reads, revocation, inspection result/expiry and orphan containment remain maintenance. |

## `convex/micrositeMediaHttp.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `deliverMicrositeImage` | 1/2/5 | Authoring intent/claim/finalization guards; public delivery checks effective publication and eligibility. Existing authorized private reads, revocation, inspection result/expiry and orphan containment remain maintenance. |

## `convex/micrositeResources.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `requestInspection` | 1/2/5 | Authoring intent/claim/finalization guards; public delivery checks effective publication and eligibility. Existing authorized private reads, revocation, inspection result/expiry and orphan containment remain maintenance. |
| `approve` | 1/2/5 | Authoring intent/claim/finalization guards; public delivery checks effective publication and eligibility. Existing authorized private reads, revocation, inspection result/expiry and orphan containment remain maintenance. |
| `revokeDesignation` | 1/2/5 | Authoring intent/claim/finalization guards; public delivery checks effective publication and eligibility. Existing authorized private reads, revocation, inspection result/expiry and orphan containment remain maintenance. |
| `claimTransfer` | 1/2/5 | Authoring intent/claim/finalization guards; public delivery checks effective publication and eligibility. Existing authorized private reads, revocation, inspection result/expiry and orphan containment remain maintenance. |
| `finish` | 1/2/5 | Authoring intent/claim/finalization guards; public delivery checks effective publication and eligibility. Existing authorized private reads, revocation, inspection result/expiry and orphan containment remain maintenance. |
| `expireInspection` | 1/2/5 | Authoring intent/claim/finalization guards; public delivery checks effective publication and eligibility. Existing authorized private reads, revocation, inspection result/expiry and orphan containment remain maintenance. |
| `inspect` | 1/2/5 | Authoring intent/claim/finalization guards; public delivery checks effective publication and eligibility. Existing authorized private reads, revocation, inspection result/expiry and orphan containment remain maintenance. |
| `setInspectionSuspension` | 1/2/5 | Authoring intent/claim/finalization guards; public delivery checks effective publication and eligibility. Existing authorized private reads, revocation, inspection result/expiry and orphan containment remain maintenance. |
| `forDelivery` | 1/2/5 | Authoring intent/claim/finalization guards; public delivery checks effective publication and eligibility. Existing authorized private reads, revocation, inspection result/expiry and orphan containment remain maintenance. |

## `convex/micrositeResourcesHttp.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `readInspectionFile` | 1/2/5 | Authoring intent/claim/finalization guards; public delivery checks effective publication and eligibility. Existing authorized private reads, revocation, inspection result/expiry and orphan containment remain maintenance. |
| `deliverPublicResource` | 1/2/5 | Authoring intent/claim/finalization guards; public delivery checks effective publication and eligibility. Existing authorized private reads, revocation, inspection result/expiry and orphan containment remain maintenance. |

## `convex/mutations/affiliate.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `ensureReferralCode` | 4/5 | Platform affiliate/referral/payout subsystem, independent of tenant operational-work admission; existing principal and ledger controls unchanged. |
| `setReferredByCode` | 4/5 | Platform affiliate/referral/payout subsystem, independent of tenant operational-work admission; existing principal and ledger controls unchanged. |

## `convex/mutations/affiliateInvites.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `createAffiliateUser` | 4/5 | Platform affiliate/referral/payout subsystem, independent of tenant operational-work admission; existing principal and ledger controls unchanged. |
| `updateAffiliateInviteToken` | 4/5 | Platform affiliate/referral/payout subsystem, independent of tenant operational-work admission; existing principal and ledger controls unchanged. |
| `ensureReferralCodeInternal` | 4/5 | Platform affiliate/referral/payout subsystem, independent of tenant operational-work admission; existing principal and ledger controls unchanged. |
| `revokeAffiliateInvite` | 4/5 | Platform affiliate/referral/payout subsystem, independent of tenant operational-work admission; existing principal and ledger controls unchanged. |

## `convex/mutations/affiliateLedger.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `upsertMyLedgerForPeriod` | 4/5 | Platform affiliate/referral/payout subsystem, independent of tenant operational-work admission; existing principal and ledger controls unchanged. |
| `upsertMyCurrentPeriodLedger` | 4/5 | Platform affiliate/referral/payout subsystem, independent of tenant operational-work admission; existing principal and ledger controls unchanged. |
| `lockLedgerPeriod` | 4/5 | Platform affiliate/referral/payout subsystem, independent of tenant operational-work admission; existing principal and ledger controls unchanged. |
| `markLedgerPaid` | 4/5 | Platform affiliate/referral/payout subsystem, independent of tenant operational-work admission; existing principal and ledger controls unchanged. |
| `unmarkLedgerPaid` | 4/5 | Platform affiliate/referral/payout subsystem, independent of tenant operational-work admission; existing principal and ledger controls unchanged. |

## `convex/mutations/affiliatePayoutBatches.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `createPayoutBatchAndMarkPaid` | 4/5 | Platform affiliate/referral/payout subsystem, independent of tenant operational-work admission; existing principal and ledger controls unchanged. |
| `voidPayoutBatchAndRevertPaid` | 4/5 | Platform affiliate/referral/payout subsystem, independent of tenant operational-work admission; existing principal and ledger controls unchanged. |

## `convex/mutations/affiliatePayoutRequests.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `createPayoutRequest` | 4/5 | Platform affiliate/referral/payout subsystem, independent of tenant operational-work admission; existing principal and ledger controls unchanged. |
| `cancelMyPayoutRequest` | 4/5 | Platform affiliate/referral/payout subsystem, independent of tenant operational-work admission; existing principal and ledger controls unchanged. |
| `approvePayoutRequest` | 4/5 | Platform affiliate/referral/payout subsystem, independent of tenant operational-work admission; existing principal and ledger controls unchanged. |
| `denyPayoutRequest` | 4/5 | Platform affiliate/referral/payout subsystem, independent of tenant operational-work admission; existing principal and ledger controls unchanged. |
| `completePayoutRequestAsBatch` | 4/5 | Platform affiliate/referral/payout subsystem, independent of tenant operational-work admission; existing principal and ledger controls unchanged. |

## `convex/mutations/assessmentDuplicateCleanup.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `cleanup` | 5 | Existing isolated QA/platform acquisition subsystem, outside subscription tenant operations. Existing environment/fixture/auth boundaries retained; not exercised against production. |

## `convex/mutations/availability.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `setWeeklyAvailability` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `setAvailabilityOverride` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |

## `convex/mutations/billing.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `setStripeCustomerId` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `syncSubscription` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `recordSubscriptionInvoice` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `reconcileCanonicalSubscription` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `beginStripeWebhookEvent` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `completeStripeWebhookEvent` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `failStripeWebhookEvent` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `recordAttribution` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `recordCheckoutConsent` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |

## `convex/mutations/calendarConnections.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `create` | 1/2 | Create uses existing canonical guard; edits/enable guarded; explicit disable/remove retain user security choice. Subscription pause never disconnects. |
| `update` | 1/2 | Create uses existing canonical guard; edits/enable guarded; explicit disable/remove retain user security choice. Subscription pause never disconnects. |
| `setEnabled` | 1/2 | Create uses existing canonical guard; edits/enable guarded; explicit disable/remove retain user security choice. Subscription pause never disconnects. |
| `remove` | 2 | Create uses existing canonical guard; edits/enable guarded; explicit disable/remove retain user security choice. Subscription pause never disconnects. |

## `convex/mutations/calendarSync.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `beginSyncAttempt` | 1/5 | Calendar admission, queued/final-result and final-insert checks; diagnostics/failure recording remain maintenance. Owner classification reaches the same final-insert helper. |
| `cronTick` | 1/5 | Calendar admission, queued/final-result and final-insert checks; diagnostics/failure recording remain maintenance. Owner classification reaches the same final-insert helper. |
| `processSyncResults` | 1/5 | Calendar admission, queued/final-result and final-insert checks; diagnostics/failure recording remain maintenance. Owner classification reaches the same final-insert helper. |
| `confirmEventClassification` | 1/5 | Calendar admission, queued/final-result and final-insert checks; diagnostics/failure recording remain maintenance. Owner classification reaches the same final-insert helper. |
| `acknowledgeMissingReservation` | 1/5 | Calendar admission, queued/final-result and final-insert checks; diagnostics/failure recording remain maintenance. Owner classification reaches the same final-insert helper. |
| `recordSyncError` | 1/5 | Calendar admission, queued/final-result and final-insert checks; diagnostics/failure recording remain maintenance. Owner classification reaches the same final-insert helper. |
| `triggerSync` | 1/5 | Calendar admission, queued/final-result and final-insert checks; diagnostics/failure recording remain maintenance. Owner classification reaches the same final-insert helper. |

## `convex/mutations/cleanerLeads.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `createCleanerLeadBySlug` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `updateCleanerLeadStatus` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |

## `convex/mutations/cleanerPayments.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `createCleanerPayment` | 4 | Worker new terms/review require source-job proof; existing immutable obligations support corrections/settlement/reversal. Partner proposals/positive acceptance check both tenants; governing accepted obligations retain fulfillment/ledger controls. Retired financial endpoints remain tombstones. |
| `markCleanerPaidOutside` | 4 | Worker new terms/review require source-job proof; existing immutable obligations support corrections/settlement/reversal. Partner proposals/positive acceptance check both tenants; governing accepted obligations retain fulfillment/ledger controls. Retired financial endpoints remain tombstones. |
| `markCleanerPaidViaStripe` | 4 | Worker new terms/review require source-job proof; existing immutable obligations support corrections/settlement/reversal. Partner proposals/positive acceptance check both tenants; governing accepted obligations retain fulfillment/ledger controls. Retired financial endpoints remain tombstones. |
| `createCleanerPaymentBatch` | 4 | Worker new terms/review require source-job proof; existing immutable obligations support corrections/settlement/reversal. Partner proposals/positive acceptance check both tenants; governing accepted obligations retain fulfillment/ledger controls. Retired financial endpoints remain tombstones. |
| `markCleanerBatchPaidOutside` | 4 | Worker new terms/review require source-job proof; existing immutable obligations support corrections/settlement/reversal. Partner proposals/positive acceptance check both tenants; governing accepted obligations retain fulfillment/ledger controls. Retired financial endpoints remain tombstones. |
| `updateCleanerPaymentAmount` | 4 | Worker new terms/review require source-job proof; existing immutable obligations support corrections/settlement/reversal. Partner proposals/positive acceptance check both tenants; governing accepted obligations retain fulfillment/ledger controls. Retired financial endpoints remain tombstones. |
| `sendStripeConnectInvite` | 4 | Worker new terms/review require source-job proof; existing immutable obligations support corrections/settlement/reversal. Partner proposals/positive acceptance check both tenants; governing accepted obligations retain fulfillment/ledger controls. Retired financial endpoints remain tombstones. |

## `convex/mutations/cleanerStripeConnect.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `setCleanerStripeConnectAccount` | 4/2 | Merchant/recipient onboarding, ownership and financial recovery retain existing authorization; cannot create operational jobs or commitments. |

## `convex/mutations/clientRelationships.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `create` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `update` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `createFromClientRequest` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `linkClientRequest` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `linkCommercialAccount` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `linkProperty` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |

## `convex/mutations/clientRequestScheduleProposals.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `createOrReplace` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `withdraw` | 2 | Existing authorized historical/security/decline/cancellation cleanup; no new work entitlement. |
| `accept` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `decline` | 2 | Existing authorized historical/security/decline/cancellation cleanup; no new work entitlement. |

## `convex/mutations/clientRequests.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `createAuthenticatedClientRequest` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `createClientRequestByToken` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `updateRequestStatus` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `archiveClientRequest` | 2 | Existing authorized historical/security/decline/cancellation cleanup; no new work entitlement. |
| `declineJobRequest` | 2 | Existing authorized historical/security/decline/cancellation cleanup; no new work entitlement. |
| `createPropertyFromRequest` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `createManualClientRequest` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `updateLeadDetails` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `updateLeadStage` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `updateLeadNotes` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `updateNextFollowUp` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `generateClientPortalLink` | 2 | Existing authorized historical/security/decline/cancellation cleanup; no new work entitlement. |
| `updateClientNotesByToken` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `submitClientFeedbackByToken` | 2 | Existing authorized historical/security/decline/cancellation cleanup; no new work entitlement. |
| `markFeedbackReviewed` | 2 | Existing authorized historical/security/decline/cancellation cleanup; no new work entitlement. |
| `toggleFeedbackFeaturedOnSite` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |

## `convex/mutations/clientResourceAssignments.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `addResourcesToClient` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `removeAccess` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |

## `convex/mutations/commercialAccounts.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `create` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `update` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `pauseCommercialAccount` | 2 | Existing authorized historical/security/decline/cancellation cleanup; no new work entitlement. |
| `resumeCommercialAccount` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `endCommercialAccount` | 2 | Existing authorized historical/security/decline/cancellation cleanup; no new work entitlement. |

## `convex/mutations/commercialSchedules.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `create` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `update` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `pause` | 2 | Existing authorized historical/security/decline/cancellation cleanup; no new work entitlement. |
| `reactivate` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `end` | 2 | Existing authorized historical/security/decline/cancellation cleanup; no new work entitlement. |
| `generateCommercialJobsFromSchedule` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |

## `convex/mutations/companies.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `updateCompanyProfile` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `upsertCompanySettings` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `setDefaultManager` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |

## `convex/mutations/companyAddOns.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `create` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `update` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `enablePreset` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `archive` | 2 | Existing authorized historical/security/decline/cancellation cleanup; no new work entitlement. |
| `restore` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `reorder` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |

## `convex/mutations/companyOnboardingDocuments.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `upsertMetadata` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `attachPdf` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `removePdf` | 2 | Existing authorized historical/security/decline/cancellation cleanup; no new work entitlement. |

## `convex/mutations/companyResources.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `finalizeUpload` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `updateDetails` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `archive` | 2 | Existing authorized historical/security/decline/cancellation cleanup; no new work entitlement. |
| `restore` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `deleteArchived` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |

## `convex/mutations/companySites.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `upsertSite` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `ensurePublicRequestToken` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `setApplicationsEnabled` | 1/2 | Operational activation/grants guarded; disable/revocation/demotion remain authorized. |

## `convex/mutations/companyStripeConnect.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `reserveCompanyConnectFlow` | 4/2 | Merchant/recipient onboarding, ownership and financial recovery retain existing authorization; cannot create operational jobs or commitments. |
| `recordCompanyConnectPending` | 4/2 | Merchant/recipient onboarding, ownership and financial recovery retain existing authorization; cannot create operational jobs or commitments. |
| `activateCompanyMerchant` | 4/2 | Merchant/recipient onboarding, ownership and financial recovery retain existing authorization; cannot create operational jobs or commitments. |
| `syncCompanyStripeConnectStatus` | 4/2 | Merchant/recipient onboarding, ownership and financial recovery retain existing authorization; cannot create operational jobs or commitments. |

## `convex/mutations/documentTemplates.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `create` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `update` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `setDefault` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `restoreScrubDefault` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |

## `convex/mutations/employees.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `updateEmployeeStatus` | 1/2 | Operational activation/grants guarded; disable/revocation/demotion remain authorized. |
| `updateManagerPermissions` | 1/2 | Operational activation/grants guarded; disable/revocation/demotion remain authorized. |

## `convex/mutations/forms.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `createFromTemplate` | 3 | Authenticated executor/admitted work for evidence writes; existing capability plus admitted work for review/inspection; final submission checks in lib/jobSubmission. |
| `updateItem` | 3 | Authenticated executor/admitted work for evidence writes; existing capability plus admitted work for review/inspection; final submission checks in lib/jobSubmission. |
| `updateScore` | 3 | Authenticated executor/admitted work for evidence writes; existing capability plus admitted work for review/inspection; final submission checks in lib/jobSubmission. |
| `markAllComplete` | 3 | Authenticated executor/admitted work for evidence writes; existing capability plus admitted work for review/inspection; final submission checks in lib/jobSubmission. |
| `confirmSection` | 3 | Authenticated executor/admitted work for evidence writes; existing capability plus admitted work for review/inspection; final submission checks in lib/jobSubmission. |
| `addPhoto` | 3 | Authenticated executor/admitted work for evidence writes; existing capability plus admitted work for review/inspection; final submission checks in lib/jobSubmission. |
| `approve` | 3 | Authenticated executor/admitted work for evidence writes; existing capability plus admitted work for review/inspection; final submission checks in lib/jobSubmission. |
| `requestRework` | 3 | Authenticated executor/admitted work for evidence writes; existing capability plus admitted work for review/inspection; final submission checks in lib/jobSubmission. |
| `submit` | 3 | Authenticated executor/admitted work for evidence writes; existing capability plus admitted work for review/inspection; final submission checks in lib/jobSubmission. |

## `convex/mutations/inspections.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `submit` | 3 | Authenticated executor/admitted work for evidence writes; existing capability plus admitted work for review/inspection; final submission checks in lib/jobSubmission. |
| `reopenInspection` | 3 | Authenticated executor/admitted work for evidence writes; existing capability plus admitted work for review/inspection; final submission checks in lib/jobSubmission. |

## `convex/mutations/inventoryTemplates.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `create` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `update` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `remove` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `applyToProperty` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |

## `convex/mutations/invoices.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `createFromJob` | 4 | New invoice sources require owned approved/admitted job evidence. Existing invoice collection, delivery, payment application and authorized historical reads keep their existing invariant/merchant checks. |
| `create` | 4 | New invoice sources require owned approved/admitted job evidence. Existing invoice collection, delivery, payment application and authorized historical reads keep their existing invariant/merchant checks. |
| `generateFromJobs` | 4 | New invoice sources require owned approved/admitted job evidence. Existing invoice collection, delivery, payment application and authorized historical reads keep their existing invariant/merchant checks. |
| `updateDraft` | 4/2 | New invoice sources require owned approved/admitted job evidence. Existing invoice collection, delivery, payment application and authorized historical reads keep their existing invariant/merchant checks. |
| `markIssued` | 4/2 | New invoice sources require owned approved/admitted job evidence. Existing invoice collection, delivery, payment application and authorized historical reads keep their existing invariant/merchant checks. |
| `markPaid` | 4/2 | New invoice sources require owned approved/admitted job evidence. Existing invoice collection, delivery, payment application and authorized historical reads keep their existing invariant/merchant checks. |
| `voidInvoice` | 4/2 | New invoice sources require owned approved/admitted job evidence. Existing invoice collection, delivery, payment application and authorized historical reads keep their existing invariant/merchant checks. |

## `convex/mutations/jobAutomationRules.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `upsert` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |

## `convex/mutations/jobs.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `confirmClientRequestSchedule` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `create` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `createQuick` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `update` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `cancel` | 2 | Existing authorized historical/security/decline/cancellation cleanup; no new work entitlement. |
| `acceptJob` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `denyJob` | 2 | Existing authorized historical/security/decline/cancellation cleanup; no new work entitlement. |
| `cleanerCancelJob` | 2 | Existing authorized historical/security/decline/cancellation cleanup; no new work entitlement. |
| `reassignJob` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `arriveJob` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `startJob` | 3/1 | Start only while eligible; same-job admitted continuation after restriction; exact current execution/assignment and session/capability checks retained. |
| `pauseJob` | 3/1 | Start only while eligible; same-job admitted continuation after restriction; exact current execution/assignment and session/capability checks retained. |
| `resumeJob` | 3/1 | Start only while eligible; same-job admitted continuation after restriction; exact current execution/assignment and session/capability checks retained. |
| `completeJob` | 3/1 | Start only while eligible; same-job admitted continuation after restriction; exact current execution/assignment and session/capability checks retained. |
| `ownerStartJob` | 3/1 | Start only while eligible; same-job admitted continuation after restriction; exact current execution/assignment and session/capability checks retained. |
| `ownerPauseJob` | 3/1 | Start only while eligible; same-job admitted continuation after restriction; exact current execution/assignment and session/capability checks retained. |
| `ownerResumeJob` | 3/1 | Start only while eligible; same-job admitted continuation after restriction; exact current execution/assignment and session/capability checks retained. |
| `ownerCompleteJob` | 3/1 | Start only while eligible; same-job admitted continuation after restriction; exact current execution/assignment and session/capability checks retained. |
| `ownerSubmitInspection` | 3/1 | Start only while eligible; same-job admitted continuation after restriction; exact current execution/assignment and session/capability checks retained. |
| `updatePlannedCleanerPay` | 5 | Retired endpoint remains nonoperational; no new exception. |
| `updateInventoryChecklistItem` | 3/1 | Start only while eligible; same-job admitted continuation after restriction; exact current execution/assignment and session/capability checks retained. |

## `convex/mutations/manuals.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `seedManuals` | 2/5 | Existing timer safety closure, decline resolution, personal onboarding preferences, notification acknowledgments, authorized manual/storage validation or maintenance; no operational entitlement grant. |

## `convex/mutations/notifications.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `markAsRead` | 2/5 | Existing timer safety closure, decline resolution, personal onboarding preferences, notification acknowledgments, authorized manual/storage validation or maintenance; no operational entitlement grant. |
| `markAllAsRead` | 2/5 | Existing timer safety closure, decline resolution, personal onboarding preferences, notification acknowledgments, authorized manual/storage validation or maintenance; no operational entitlement grant. |
| `markReadUpTo` | 2/5 | Existing timer safety closure, decline resolution, personal onboarding preferences, notification acknowledgments, authorized manual/storage validation or maintenance; no operational entitlement grant. |

## `convex/mutations/partners.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `addContact` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `removeContact` | 2 | Existing authorized historical/security/decline/cancellation cleanup; no new work entitlement. |
| `connectByEmail` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `acceptConnection` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `declineConnection` | 2 | Existing authorized historical/security/decline/cancellation cleanup; no new work entitlement. |
| `disconnectConnection` | 2 | Existing authorized historical/security/decline/cancellation cleanup; no new work entitlement. |
| `acceptSharedJob` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `rejectSharedJob` | 2 | Existing authorized historical/security/decline/cancellation cleanup; no new work entitlement. |
| `shareJob` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |

## `convex/mutations/properties.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `create` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `bulkCreate` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `update` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `updateWalkthroughFacts` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `updateInventoryItems` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `addInventoryItem` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `removeInventoryItem` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `toggleActive` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `manage` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |

## `convex/mutations/proposals.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `createProposalFromLead` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `updateProposal` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `markProposalSent` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `markProposalAccepted` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `addCatalogAddOnLine` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `addCustomAddOnLine` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `updateAddOnLine` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `removeAddOnLine` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `returnProposalToDraft` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `markProposalDeclined` | 2 | Existing authorized historical/security/decline/cancellation cleanup; no new work entitlement. |

## `convex/mutations/redFlags.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `create` | 3/2 | Safety reporting and existing dispute cleanup remain authorized; nonsafety execution requires admitted work. Maintenance follow-up is new work. |
| `updateStatus` | 2 | Safety reporting and existing dispute cleanup remain authorized; nonsafety execution requires admitted work. Maintenance follow-up is new work. |
| `managerResolveRedFlag` | 2 | Safety reporting and existing dispute cleanup remain authorized; nonsafety execution requires admitted work. Maintenance follow-up is new work. |
| `managerUpdateLifecycle` | 2 | Safety reporting and existing dispute cleanup remain authorized; nonsafety execution requires admitted work. Maintenance follow-up is new work. |
| `createMaintenanceJob` | 1 | Safety reporting and existing dispute cleanup remain authorized; nonsafety execution requires admitted work. Maintenance follow-up is new work. |

## `convex/mutations/resourceUploadIntents.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `begin` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `registerCandidate` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `cancel` | 2 | Existing authorized historical/security/decline/cancellation cleanup; no new work entitlement. |
| `cleanupExpired` | 2 | Existing authorized historical/security/decline/cancellation cleanup; no new work entitlement. |
| `reconcileOrphan` | 2 | Existing authorized historical/security/decline/cancellation cleanup; no new work entitlement. |

## `convex/mutations/scheduleEmail.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `schedulePasswordResetEmail` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `scheduleClientPasswordResetEmail` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `scheduleAffiliateInviteEmail` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `scheduleInviteEmail` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `scheduleClientInviteEmail` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |

## `convex/mutations/serviceAgreements.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `createDraftFromAcceptedProposal` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `update` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `applyApprovedTemplate` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `regenerateFromTemplateSnapshot` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `markReady` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `markSent` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `returnToDraft` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `markSigned` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `markCancelled` | 2 | Existing authorized historical/security/decline/cancellation cleanup; no new work entitlement. |
| `clientAccept` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `clientDecline` | 2 | Existing authorized historical/security/decline/cancellation cleanup; no new work entitlement. |

## `convex/mutations/servicePriceOffers.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `issue` | 5 | Existing internal/platform maintenance; no subscription-work exception introduced. |
| `respond` | 5 | Existing internal/platform maintenance; no subscription-work exception introduced. |
| `recordOutsideAcceptance` | 5 | Existing internal/platform maintenance; no subscription-work exception introduced. |
| `markNoCharge` | 5 | Existing internal/platform maintenance; no subscription-work exception introduced. |
| `confirmDeliveredAddOns` | 5 | Existing internal/platform maintenance; no subscription-work exception introduced. |

## `convex/mutations/settlements.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `upsertSettlementForSharedJob` | 4 | Worker new terms/review require source-job proof; existing immutable obligations support corrections/settlement/reversal. Partner proposals/positive acceptance check both tenants; governing accepted obligations retain fulfillment/ledger controls. Retired financial endpoints remain tombstones. |
| `markSettlementPaid` | 4 | Worker new terms/review require source-job proof; existing immutable obligations support corrections/settlement/reversal. Partner proposals/positive acceptance check both tenants; governing accepted obligations retain fulfillment/ledger controls. Retired financial endpoints remain tombstones. |
| `markSettlementPaidViaStripe` | 4 | Worker new terms/review require source-job proof; existing immutable obligations support corrections/settlement/reversal. Partner proposals/positive acceptance check both tenants; governing accepted obligations retain fulfillment/ledger controls. Retired financial endpoints remain tombstones. |
| `createSettlementBatch` | 4 | Worker new terms/review require source-job proof; existing immutable obligations support corrections/settlement/reversal. Partner proposals/positive acceptance check both tenants; governing accepted obligations retain fulfillment/ledger controls. Retired financial endpoints remain tombstones. |
| `markSettlementBatchPaidOutside` | 4 | Worker new terms/review require source-job proof; existing immutable obligations support corrections/settlement/reversal. Partner proposals/positive acceptance check both tenants; governing accepted obligations retain fulfillment/ledger controls. Retired financial endpoints remain tombstones. |
| `markSettlementBatchPaidViaStripe` | 4 | Worker new terms/review require source-job proof; existing immutable obligations support corrections/settlement/reversal. Partner proposals/positive acceptance check both tenants; governing accepted obligations retain fulfillment/ledger controls. Retired financial endpoints remain tombstones. |

## `convex/mutations/smartEstimates.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `openDraft` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `saveDraft` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `replaceWalkthrough` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `approve` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `applyToProposal` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `previewOpen` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `previewSave` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `previewReplaceWalkthrough` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `previewApprove` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `previewApply` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |

## `convex/mutations/smartPricingProfiles.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `change` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `previewChange` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |

## `convex/mutations/storage.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `generateUploadUrl` | 2/5 | Existing timer safety closure, decline resolution, personal onboarding preferences, notification acknowledgments, authorized manual/storage validation or maintenance; no operational entitlement grant. |
| `validateUpload` | 2/5 | Existing timer safety closure, decline resolution, personal onboarding preferences, notification acknowledgments, authorized manual/storage validation or maintenance; no operational entitlement grant. |

## `convex/mutations/stripeConnect.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `setStripeConnectAccount` | 4/2 | Merchant/recipient onboarding, ownership and financial recovery retain existing authorization; cannot create operational jobs or commitments. |
| `setAffiliateStripeAccount` | 4/2 | Merchant/recipient onboarding, ownership and financial recovery retain existing authorization; cannot create operational jobs or commitments. |
| `syncStripeConnectFields` | 4/2 | Merchant/recipient onboarding, ownership and financial recovery retain existing authorization; cannot create operational jobs or commitments. |

## `convex/mutations/stripePayouts.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `markBatchProcessing` | 4 | Worker new terms/review require source-job proof; existing immutable obligations support corrections/settlement/reversal. Partner proposals/positive acceptance check both tenants; governing accepted obligations retain fulfillment/ledger controls. Retired financial endpoints remain tombstones. |
| `markBatchPaid` | 4 | Worker new terms/review require source-job proof; existing immutable obligations support corrections/settlement/reversal. Partner proposals/positive acceptance check both tenants; governing accepted obligations retain fulfillment/ledger controls. Retired financial endpoints remain tombstones. |
| `markBatchFailed` | 4 | Worker new terms/review require source-job proof; existing immutable obligations support corrections/settlement/reversal. Partner proposals/positive acceptance check both tenants; governing accepted obligations retain fulfillment/ledger controls. Retired financial endpoints remain tombstones. |

## `convex/mutations/teams.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `create` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `update` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `setActive` | 1/2 | Operational activation/grants guarded; disable/revocation/demotion remain authorized. |
| `addMember` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `removeMember` | 2 | Existing authorized historical/security/decline/cancellation cleanup; no new work entitlement. |
| `setMemberRole` | 1/2 | Operational activation/grants guarded; disable/revocation/demotion remain authorized. |

## `convex/mutations/walkthroughs.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `create` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `createFromClientRequest` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `startFromClientRequest` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `update` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `complete` | 6 → 1 | No equivalent verified execution admission; completion contained during restriction pending explicit founder verification policy. Completed/proposal-created retry is unchanged. |
| `archive` | 2 | Existing authorized historical/security/decline/cancellation cleanup; no new work entitlement. |

## `convex/mutations/workers.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `ensureWorkerProfileForUser` | 5 | Identity/profile compatibility for existing staff; does not admit restricted work or assign jobs. |
| `backfillCompanyWorkerProfiles` | 5 | Identity/profile compatibility for existing staff; does not admit restricted work or assign jobs. |
| `changeOperationalRole` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `upsertWorkerProfile` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `updateWorkerProfile` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `setWorkerStatus` | 1/2 | Operational activation/grants guarded; disable/revocation/demotion remain authorized. |
| `updateWorkerEligibility` | 1/2 | Operational activation/grants guarded; disable/revocation/demotion remain authorized. |
| `setFastModeEligibility` | 1/2 | Operational activation/grants guarded; disable/revocation/demotion remain authorized. |
| `upsertWorkerDocumentStatus` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `upsertWorkerOnboardingItem` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `completeWorkerOnboardingItem` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |
| `completeMyOnboardingItem` | 1 | Explicit operation guard after authenticated tenant/capability resolution, existing requireActiveSubscription, or shared final-write helper. Canonical full/grace permit; strict restriction/unresolved block; shadow unchanged. |

## `convex/operationalEmailActions.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `dispatch` | 1/2/5 | Assignment beginSend rechecks tenant eligibility before provider call; cross-tenant shared invitation rechecks both companies. Existing completion/approval/security mail retains original authorization; no mail was sent for validation. |

## `convex/operationalEmailDelivery.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `adoptQueued` | 1/2/5 | Assignment beginSend rechecks tenant eligibility before provider call; cross-tenant shared invitation rechecks both companies. Existing completion/approval/security mail retains original authorization; no mail was sent for validation. |
| `expireClaim` | 1/2/5 | Assignment beginSend rechecks tenant eligibility before provider call; cross-tenant shared invitation rechecks both companies. Existing completion/approval/security mail retains original authorization; no mail was sent for validation. |
| `claim` | 1/2/5 | Assignment beginSend rechecks tenant eligibility before provider call; cross-tenant shared invitation rechecks both companies. Existing completion/approval/security mail retains original authorization; no mail was sent for validation. |
| `beginSend` | 1/2/5 | Assignment beginSend rechecks tenant eligibility before provider call; cross-tenant shared invitation rechecks both companies. Existing completion/approval/security mail retains original authorization; no mail was sent for validation. |
| `finish` | 1/2/5 | Assignment beginSend rechecks tenant eligibility before provider call; cross-tenant shared invitation rechecks both companies. Existing completion/approval/security mail retains original authorization; no mail was sent for validation. |
| `recover` | 1/2/5 | Assignment beginSend rechecks tenant eligibility before provider call; cross-tenant shared invitation rechecks both companies. Existing completion/approval/security mail retains original authorization; no mail was sent for validation. |

## `convex/outgoingMutations.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `createDraftTerms` | 4 | Worker new terms/review require source-job proof; existing immutable obligations support corrections/settlement/reversal. Partner proposals/positive acceptance check both tenants; governing accepted obligations retain fulfillment/ledger controls. Retired financial endpoints remain tombstones. |
| `updateDraftTerms` | 4 | Worker new terms/review require source-job proof; existing immutable obligations support corrections/settlement/reversal. Partner proposals/positive acceptance check both tenants; governing accepted obligations retain fulfillment/ledger controls. Retired financial endpoints remain tombstones. |
| `approveAndMaterialize` | 4 | Worker new terms/review require source-job proof; existing immutable obligations support corrections/settlement/reversal. Partner proposals/positive acceptance check both tenants; governing accepted obligations retain fulfillment/ledger controls. Retired financial endpoints remain tombstones. |
| `recordOutsideSettlement` | 4 | Worker new terms/review require source-job proof; existing immutable obligations support corrections/settlement/reversal. Partner proposals/positive acceptance check both tenants; governing accepted obligations retain fulfillment/ledger controls. Retired financial endpoints remain tombstones. |
| `adjustObligation` | 4 | Worker new terms/review require source-job proof; existing immutable obligations support corrections/settlement/reversal. Partner proposals/positive acceptance check both tenants; governing accepted obligations retain fulfillment/ledger controls. Retired financial endpoints remain tombstones. |
| `voidObligation` | 4 | Worker new terms/review require source-job proof; existing immutable obligations support corrections/settlement/reversal. Partner proposals/positive acceptance check both tenants; governing accepted obligations retain fulfillment/ledger controls. Retired financial endpoints remain tombstones. |
| `reverseOutsideSettlement` | 4 | Worker new terms/review require source-job proof; existing immutable obligations support corrections/settlement/reversal. Partner proposals/positive acceptance check both tenants; governing accepted obligations retain fulfillment/ledger controls. Retired financial endpoints remain tombstones. |

## `convex/ownerOnboarding.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `updatePreferences` | 2/5 | Existing timer safety closure, decline resolution, personal onboarding preferences, notification acknowledgments, authorized manual/storage validation or maintenance; no operational entitlement grant. |
| `recordCleanerInviteEmailSent` | 2/5 | Existing timer safety closure, decline resolution, personal onboarding preferences, notification acknowledgments, authorized manual/storage validation or maintenance; no operational entitlement grant. |

## `convex/partnerCompensation.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `propose` | 1/4 | Worker new terms/review require source-job proof; existing immutable obligations support corrections/settlement/reversal. Partner proposals/positive acceptance check both tenants; governing accepted obligations retain fulfillment/ledger controls. Retired financial endpoints remain tombstones. |
| `respond` | 1/4 | Worker new terms/review require source-job proof; existing immutable obligations support corrections/settlement/reversal. Partner proposals/positive acceptance check both tenants; governing accepted obligations retain fulfillment/ledger controls. Retired financial endpoints remain tombstones. |
| `approve` | 4 | Worker new terms/review require source-job proof; existing immutable obligations support corrections/settlement/reversal. Partner proposals/positive acceptance check both tenants; governing accepted obligations retain fulfillment/ledger controls. Retired financial endpoints remain tombstones. |

## `convex/platformProvisioning.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `setAdministrator` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `setComplimentarySubscription` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |

## `convex/proposalDeliveryActions.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `sendProposal` | 1/2/5 | Private prepare/positive acceptance guards before operational write; decline and recording an already attempted delivery remain available. |
| `getProposalByToken` | 1/2/5 | Private prepare/positive acceptance guards before operational write; decline and recording an already attempted delivery remain available. |
| `respondToProposal` | 1/2/5 | Private prepare/positive acceptance guards before operational write; decline and recording an already attempted delivery remain available. |

## `convex/proposalDeliveryInternal.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `prepareProposalEmail` | 1/2/5 | Private prepare/positive acceptance guards before operational write; decline and recording an already attempted delivery remain available. |
| `finishProposalEmail` | 1/2/5 | Private prepare/positive acceptance guards before operational write; decline and recording an already attempted delivery remain available. |
| `respondToProposalByTokenHash` | 1/2/5 | Private prepare/positive acceptance guards before operational write; decline and recording an already attempted delivery remain available. |

## `convex/qaFixtures.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `status` | 5 | Existing isolated QA/platform acquisition subsystem, outside subscription tenant operations. Existing environment/fixture/auth boundaries retained; not exercised against production. |
| `seed` | 5 | Existing isolated QA/platform acquisition subsystem, outside subscription tenant operations. Existing environment/fixture/auth boundaries retained; not exercised against production. |
| `reset` | 5 | Existing isolated QA/platform acquisition subsystem, outside subscription tenant operations. Existing environment/fixture/auth boundaries retained; not exercised against production. |
| `reseed` | 5 | Existing isolated QA/platform acquisition subsystem, outside subscription tenant operations. Existing environment/fixture/auth boundaries retained; not exercised against production. |

## `convex/qaFixturesInternal.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `seed` | 5 | Existing isolated QA/platform acquisition subsystem, outside subscription tenant operations. Existing environment/fixture/auth boundaries retained; not exercised against production. |
| `reset` | 5 | Existing isolated QA/platform acquisition subsystem, outside subscription tenant operations. Existing environment/fixture/auth boundaries retained; not exercised against production. |

## `convex/rateLimitInternal.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `enforce` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |

## `convex/resourceUploads.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `finalize` | 1/2/5 | Authoring intent/claim/finalization guards; public delivery checks effective publication and eligibility. Existing authorized private reads, revocation, inspection result/expiry and orphan containment remain maintenance. |

## `convex/securityEventInternal.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `record` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |

## `convex/serviceAgreementDeliveryActions.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `sendServiceAgreement` | 1/2/5 | Private prepare/positive acceptance guards before operational write; decline and recording an already attempted delivery remain available. |

## `convex/serviceAgreementDeliveryInternal.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `prepareAgreementEmail` | 1/2/5 | Private prepare/positive acceptance guards before operational write; decline and recording an already attempted delivery remain available. |
| `finishAgreementEmail` | 1/2/5 | Private prepare/positive acceptance guards before operational write; decline and recording an already attempted delivery remain available. |

## `convex/sessionActions.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `getPrincipal` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `getStaffPrincipal` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `getClientPrincipal` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `revokeCurrent` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `revokeAllStaffSessions` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `revokeAllClientSessions` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |

## `convex/sessionInternal.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `create` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `touch` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `revoke` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |
| `revokeAllForPrincipal` | 2/1 | Existing authentication, recovery, invitation revocation and history access remain authorized. Staff creation and inactive invite activation recheck centrally in authInternal; new client relationship insertion checks lib/clientRelationships. |

## `convex/staleJobTimersInternal.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `closeConfirmed` | 2/5 | Existing timer safety closure, decline resolution, personal onboarding preferences, notification acknowledgments, authorized manual/storage validation or maintenance; no operational entitlement grant. |
| `closeAllOpenTimers` | 2/5 | Existing timer safety closure, decline resolution, personal onboarding preferences, notification acknowledgments, authorized manual/storage validation or maintenance; no operational entitlement grant. |

## `convex/subscriptionLifecycle.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `saveIntent` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `observe` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |

## `convex/subscriptionNotices.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `reconcile` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `claim` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `finish` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `tick` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `suppress` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |

## `convex/subscriptionRecovery.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `reserve` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `bindCustomer` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `startCustomer` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `prepare` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `release` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `closeUnstarted` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `sessionObserved` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `recordHistory` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |
| `webhookCheckout` | 5 | Existing private billing/reconciliation/platform authorization; canonical gates unchanged. |

## `convex/workerCompensation.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `confirmHistoricalWorkers` | 4 | Worker new terms/review require source-job proof; existing immutable obligations support corrections/settlement/reversal. Partner proposals/positive acceptance check both tenants; governing accepted obligations retain fulfillment/ledger controls. Retired financial endpoints remain tombstones. |
| `reviewCompensation` | 4 | Worker new terms/review require source-job proof; existing immutable obligations support corrections/settlement/reversal. Partner proposals/positive acceptance check both tenants; governing accepted obligations retain fulfillment/ledger controls. Retired financial endpoints remain tombstones. |

## `convex/workerDeclineReviews.ts`

| Entry point | Class | Authoritative strategy |
| --- | --- | --- |
| `resolve` | 2/5 | Existing timer safety closure, decline resolution, personal onboarding preferences, notification acknowledgments, authorized manual/storage validation or maintenance; no operational entitlement grant. |

## New diagnostic endpoints

`subscriptionOperationChecks.reviewExistingWork` (query, classes 2/6): verified owner and owned job only; returns reason/proof presence, never grants admission. `sharedAssignmentAvailable` (internal query, class 1): action freshness nonce and both-tenant canonical checks.
