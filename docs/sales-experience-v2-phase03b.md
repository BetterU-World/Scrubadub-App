# Sales Experience V2 — Phase 03B

Branch: `codex/sales-experience-v2-phase03b`, stacked on `codex/sales-experience-v2-phase03a` / draft PR #392 at approved `dcded1e207e24d2ca357bb101306672d286f31c0`. GitHub main was reconfirmed at approved production baseline `8c18fb4bc9df357cba9c42ba3fbcccf4b3068ae4`. Exact final head, draft PR and CI are recorded in the delivery response/PR. No merge, deployment, environment change or production-data access was performed.

## User-visible outcome

The existing proposal workspace now supports Bring in sales work, saved-content review, explicit email/link/portal delivery and private draft printing. It retains the same editor, canonical proposal, pricing helpers and immutable issue renderer. Dirty proposal/extra-line entries must be saved before import or delivery; preview and draft printing remain private and do not require email or issue anything.

Review shows saved customer/location, scope, prices by period, extras, notes, terms, exclusions and validity. Missing requirements are channel-specific, actionable EN/ES messages. Issuance requires explicit review confirmation. New link/email publication does not also publish to the portal. Existing historical request-origin portal visibility remains compatible.

Private printing uses browser Print / Save as PDF, with a printed DRAFT label and no issue number. It is not a native downloadable PDF generator. Issued copies render the saved immutable issue with its correct issue number. Recurring draft breakdowns honor document language and remain explicitly unissued.

## Canonical/API/lifecycle delta

- Optional proposal `publicationVersion: 1` records use of reviewed publication; it replaces 03A's blanket independent-origin block with an explicit admission marker, without introducing statuses. `portalPublishedIssueId` separately records intentional portal publication of the current issue.
- Optional `recurringQuote` is a version-two private representation of the immutable approved selection snapshot, basis and existing quote breakdown. Optional `scopeImport` records only the selected walkthrough/revision and resulting customer-facing scope.
- Optional issue `publicationVersion` preserves channel isolation through email prepare/settle. Optional `responseClientUserId` and `responseSource: client_portal` retain authenticated decision provenance. Existing issue-content validators and historical content remain unchanged.
- The existing 03A operation table gains optional issue/kind metadata for issue recovery. Existing delivery attempts gain `link` and `portal` channels. No new tables or indexes; no migrations/backfills, dependencies or lockfile changes.
- New `proposalPublishing.review/issue/revokeLink`, `proposalDeliveryActions.publishProposal`, and authenticated `clientProposals.get/respond`. New workspace operations: `salesSources`, `importScope`, `retainRecurringQuote`, `associateOperationalRequest`. API declarations updated offline, without deploying/codegen against a deployment.

Independent readiness verifies an active same-company customer, title, customer-facing scope, service classification, a preliminary or canonical service address, supported pricing, finalized extras and valid associations/validity. A request, canonical property, estimate and walkthrough are not universal prerequisites. Email requires a reviewed valid recipient, including an explicitly authored preliminary email; portal delivery requires an already active linked client account. No invitations or access grants occur.

Publishing compares the proposal revision and a reviewed digest including relevant current customer/property/request context. Workspace and new publication writes advance revisions monotonically; email settlement also preserves monotonic revisions for the new lifecycle. Source mutations and issue publication remain atomic. Operation receipts recover the committed issue/revision without publishing another issue; a changed/withdrawn issue cannot be resurrected by a stale receipt.

## Connected handoff

Estimate selection shows existing work and current approval availability. Independent estimates retain their existing explicit real-request association and approval prerequisites; links open the established estimating workspace when those steps are incomplete. Selecting a request-associated source offers explicit association with that real request, not a manufactured request.

Supported pricing uses the existing `previewTransfer` / `previewApply`, `planEstimateTransfer` and immutable approval checks. Review shows base/line differences; edited/deleted/overlapping managed lines require supported restore/adopt/remove/manual decisions. Stable managed IDs, repeated-Apply recovery and unrelated manual lines are preserved. Manual pricing changes use the existing approved-pricing confirmation/revision guard. Notes, terms and scope are not overwritten by pricing import.

Walkthrough import accepts only completed, noncancelled, same-company compatible work with the exact reviewed edit revision and explicitly confirmed `proposalReadyScopeText` matching current scope. Keep/append/replace are explicit choices; repeated operations do not duplicate scope. It imports no rooms, observations, flags, photos, captions, URLs, access/staffing/supply information or other operational fields. Scope provenance remains separate from existing estimate/walkthrough provenance.

The existing Smart Estimates release/subscription/session/sales controls remain enforced on connected sales-work access and imports. They are not used as a substitute for branch release isolation or a reason to block independent private proposal preparation.

## Recurring support and exact Phase 04 dependency

An approved $150/service base + $15/service extra + $50 initial extra + $25/month remains **$215 first service / $165 subsequent / $25 monthly separately**. The shared calculator and approval validator produce and validate this version-two private quote; customer-facing draft review/printing reuses the shared breakdown. Nothing is written into one-time/monthly fields to disguise a per-service amount. Existing manually authored prices remain separately identified and unchanged.

Per-service/first-service and unsupported mixed-period quotes remain blocked from legacy export and all new issuance channels. Removing a retained quote requires explicit owner selection and Save; there is no automatic flattening or silent discard. Supported one-time and established commercial monthly pricing retain their existing downstream constraints.

Phase 04 must implement accepted recurring-price propagation, recurrence/occurrence price consent, durable first-service and billing-period charge identities, cancellation/rescheduling behavior, monthly allocation, agreement representation, invoice composition and void/rebill deduplication before those blocks can be removed. No recurring operational billing implementation is included here.

## Delivery, token and customer privacy boundaries

- Email reuses prepare/lock/provider/settle and unknown-result recovery. Review binds recipient and revision/context. Retrying an uncertain email is explicit and warns of possible duplicate email with the same immutable issue/link; it does not invent a new pricing snapshot.
- Copy proposal link uses the existing secure nonce/hash/HMAC issue-bound token system and 60-day expiry. It is generated only after explicit reviewed publication. Renewal invalidates the old token, revocation clears link credentials, and returning to draft withdraws the issue and portal publication. Stale/replaced/withdrawn/expired tokens cannot read or respond. No second public-link system or preview token exists.
- The UI warns that a bearer link allows its holder to view/respond. Copy has a visible manual-copy fallback. Revocation remains available when reviewing an issued/final proposal, including after a page reload.
- Portal publication creates no token or email. Reads/decisions require the current same-company customer relationship, active authenticated client, explicitly published current issued snapshot and exact issue ID. `/client/proposals/:proposalId` uses the shared renderer and confirmed decisions. Disconnected clients lose access; repeated decisions cannot replace a final decision.
- Customer decisions share the immutable-issue decision helper. Request-stage updates are conditional. Pending resend settlement preserves an already-recorded decision; it does not rewrite issued content.

## Historical and operational compatibility

Legacy request-origin email/issue/response behavior and historical portal projections remain supported. New delivery methods have explicit channel isolation. Existing immutable issue content is never regenerated from later CRM, branding, catalog or draft changes.

An accepted request-free proposal has a clear explicit operational-association control. It attaches only an existing same-company request for the same customer, matching issued address and compatible service/property context, with reviewed revision and operation recovery. It creates no request or operational record and never changes customer-facing issue content. Occupied/incompatible requests fail atomically.

Agreement/account/accepted-add-on consumers still require a real compatible operational request. Commercial agreement generation remains commercial; residential service continues through its service request and existing consent-backed one-time job pricing. Portal decision identity is preserved in accepted-price validation. No automatic agreement, account, schedule, job or invoice is created by issue, import, preview or customer decision.

## Validation and consolidated QA prerequisites

Local checks: unchanged-lockfile worktree-local install, Sharp preflight, both typechecks, frontend build/prerender and focused tests. A ten-suite focused regression run passed 87 tests; final new delivery/printing/authoring checks also passed. New coverage includes request/email/property-free link issuance, snapshots/receipt recovery, stale and foreign/revoked access, expiry/renewal/revocation/withdrawal, explicit portal publication and replay-bound decisions, request-optional email and unknown settlement, private scope exclusion, stable managed-line reconciliation, exact recurring buckets/export blocks and release gating. EN/ES component checks cover draft printing, explicit channel confirmation, absence of incidental delivery and clean product language. Final CI/native-inspection results are recorded against the exact PR head.

No authenticated deployment, real email delivery, browser clipboard/print certification or physical-mobile QA is claimed. Separate founder authorization is required for deployed QA. Minimum consolidated checks:

1. Deploy the complete compatible stack to the explicitly authorized QA target, backend/schema first. Confirm current subscription/release controls and genuine existing owner, sales-only manager and separate-company sessions.
2. Three independent entry journeys: save/reopen incomplete offers, explicit customer/location/request association, catalog/manual extras, connected estimate approvals/conflicts/repeated Apply, scope-only import, retained-entry recovery and stale failures. Count canonical records and verify no incidental records/notifications.
3. In EN/ES desktop and narrow physical mobile, verify keyboard/safe areas/scrolling, 44px targets, focus restoration, private and issued print output, correct document language, clipboard fallback and clean normal-route copy.
4. Real authorized recipient: separate email, link and portal actions. Check durable unknown-email settlement, link expiry/renew/revoke/withdraw/replay, portal tenant/client revocation, immutable historical documents and explicit post-acceptance operational association. Exercise the recurring example and confirm all unsupported issuance/export remains blocked.

## Release and rollback

Both PRs remain draft/unmerged. Inherited Vercel configuration disables automatic deployment for 03A/03B, and inherited CI accepts 03A as the stacked base. No broad feature flag independently releases unfinished work.

Only after founder release approval: compatible complete backend/schema/functions/indexes first, matching frontend second. Once new issues, portal publications, decisions, quotes or receipts exist, retain their additive fields/enums and compatible issue/token readers, delivery settlement, portal route/authorization, revocation and recovery on rollback. A wholesale rollback to 03A's blanket independent-origin denial or pre-03A required-field schema would strand records/issued links and is incompatible. Retain all Phase 02 private-media protections and cleanup; never delete records or immutable issues as rollback cleanup.
