# Universal review collection — Phase 2

Development only. No production access, merge or deployment is authorized by this PR.

## Collection and identity

The owner activates a permanent URL at https://scrubscrubscrub.com/c/review/<publicId>. The existing reserved /c namespace avoids breaking an existing microsite slug. /c/<requestToken> remains request-specific and unchanged.

companyReviewLinks is a link/availability registry, not a second review database. Only owner mutations provision a cryptographically random 160-bit publicId; reads never provision it. Indexed transactional lookups make provisioning idempotent and race-safe. There is no rotation, reassignment or deletion endpoint. Retain registry rows even if the company disappears so an old identifier is never allocated to another tenant. Enable/disable preserves the URL. No bulk provisioning or migration.

New collection defaults off. getPublicCompany and submitPublic both check the flag, company existence and companySubscriptionEligibility.effectiveAllowsOperations, including its existing shadow/enforced/complimentary behavior. No separate billing policy or tier is introduced. The company schema has no separate company-active flag; suspended/inactive subscription states follow that canonical eligibility. Missing/deleted/ineligible/disabled companies return a generic unavailable state. Existing request links and authenticated service reviews are independent of this new flag.

The public projection is company name, optional already-published logo/appearance, and refreshAt. Published managed media keeps its existing publication rules; collection still works without a microsite. Public pages refresh at most every 30 seconds or the next eligibility deadline; every write rechecks current eligibility.

## Canonical records and publication

All paths write clientFeedback. clientRequestId becomes optional; existing rows and values are untouched. New optional fields are companyId, source, clientRelationshipId, authenticatedClientUserId, jobId, verification, submissionKey and submissionFingerprint. No consent or verification backfill.

Sources: request_link, company_link, client_service. Missing provenance is displayed as legacy/unknown, never verified by inference. New public/request entries are unverified. Only an authenticated, authorized approved-service submission receives approved_service verification. Contact name/email remain private. Public names are separately chosen by the customer.

The Phase 1 consent helper/version/scope is reused by all writes and publication. Consent remains optional and unchecked; featuring still requires owner authority plus complete consent. No auto-publication. Public microsite and owner preview use the same eligibility helper. New company-indexed records and legacy request-owned records are merged without duplication, with the existing newest-first ordering and public limits. A mismatched request/company relationship fails closed. Individual ratings and external links remain; no curated aggregate metric.

Owner management stays /feedback. Collection controls provide Copy/Open and availability state. Source/status filters are server-indexed; the UI states its 200-entry recent-match limit. Legacy ownership still resolves through requests, retaining the existing 2,000-request owner lookup cap; rows are not deleted or rewritten. The public legacy projection continues to consider all company requests. No history backfill is performed.

## Authenticated services and shared work

My Services provides an in-portal review dialog on eligible service occurrences, plus submitted/unavailable states. Server checks the verified client session, active relationship belonging to that principal and the job company, canonical approved status with finite approvedAt, current property/commercial location and existing clientVisibleService checks (including source-request identity).

One transaction reads by_job_reviewer before insertion. Retries/concurrent calls cannot create multiple reviews for the same job/principal. Distinct job IDs, including recurring occurrences, can each be reviewed. Reviews cannot be edited/deleted in this phase.

Copied partner jobs are excluded by both copy markers and sharedJobs.by_copiedJobId. An original customer-facing job can qualify only after its own approval and a single completed outgoing share whose fromCompanyId matches the job company. Ambiguous, incomplete or inconsistent handoffs are unavailable for verified reviews. No worker or partner details are exposed. Existing approval/shared-job behavior is not changed.

## Anonymous abuse controls and limitations

Public writes validate all bounded fields, identifiers, integer ratings, chosen names and optional contact email. A hidden honeypot rejects simple form bots. A random browser nonce (not an IP, device fingerprint or identity proof) is stored locally; only its peppered hash appears in the existing rate-limit key. Throttling is company/visitor scoped: three submissions per ten minutes, with no low shared company quota that one visitor can exhaust. Review-specific internal scheduled housekeeping removes expired counters and fences stale windows; it sends no emails and is not review-request automation.

A peppered per-submission retry key is unique within a company. Retry payload changes are rejected; matching retries return success without rewriting content. Concurrent identical content is deduplicated over 24 hours using a peppered fingerprint of the submitted fields. No network identifiers are stored. Newly created reviews remain private/unfeatured.

These measures do not prove identity or stop a determined attacker rotating visitor keys and content. No CAPTCHA, external anti-spam service, general automation engine or invasive fingerprinting is added. Monitor real abuse before choosing stronger controls. There is no claim of comprehensive anti-bot or infrastructure-level DDoS protection.

## Deployment and rollback (future, separately authorized)

1. Complete full PR CI and combined founder acceptance below.
2. Deploy optional schema fields, registry and indexes through the existing backend-first mechanism. Convex must finish index/schema readiness before dependent functions activate.
3. Deploy matching functions and frontend in coordination; old request-link clients remain compatible. No production data migration is needed. Branch codex/universal-review-collection has automatic Vercel deployment disabled.
4. Never revert to a Phase 1 backend that assumes every feedback row has a request once Phase 2 data exists. Retain optional fields, ownership helpers, link registry/availability checks and all required indexes. Preserve consent enforcement, minimized projections, legacy exclusion and retired notes no-write behavior. Prefer a focused forward correction. A frontend rollback must remain compatible with requestless rows; stop exposing new collection if necessary while retaining identifiers and records.

## Combined founder acceptance — required before Phase 2 release approval

Outstanding Phase 1 authenticated production checks were not claimed as complete. Use only a founder-authorized safe test context:

- Existing valid request link, EN/ES optional unchecked consent, branding-only response and token compatibility.
- Private/unknown-consent exclusion, explicit consent publication/unpublication, preserved legacy content/status/selection, matching owner preview.
- My Site → Reviews & Feedback, external review links, individual ratings and no aggregate average.
- Manager request access/link generation and owner-only publication/configuration.
- Enable a company link without publishing a microsite; Copy/Open, rename/slug changes, disable/re-enable and entitlement unavailability retain the identifier.
- Public submission with and without consent, private contact information and unverified provenance.
- Client My Services: approved occurrence, unfinished/ineligible/submitted states, duplicates and distinct recurring occurrences; customer-facing shared-job attribution.
- Mobile/desktop, EN/ES, dialog focus/keyboard behavior, clipboard failure/retry, loading and unavailable states.

Do not use real customer requests/testimonials for synthetic submissions. No notification campaign, consent backfill or legacy impact assessment is required; the founder waiver remains applicable.

## Phase 3 extension points — not implemented

A future delivery request can reference companyId, clientRelationshipId and jobId and call the same feedback content/consent validation. Preserve reviewer/occurrence uniqueness and customer-facing attribution. Manual/automatic email delivery, approval triggers, cooldowns, reminders and re-consent campaigns are not included. Widgets/public feeds/SDKs remain Phase 4.
