# SCRUB Subscription Reliability V1 — Phase 5

Stacked draft on Phase 4B #351, verified head `43f9a6709ab295a975c4c6b6e303d4b5804e44db`, targeting `codex/subscription-reliability-v1-phase4b`. Phase 1–4B engineering reports, subscription release-readiness and the existing founder hub/retention architecture were reused. Earlier drafts remain unmerged. This work authorizes no deployment or activation.

## Founder experience and authorization

`/admin/subscription-health` adds one section to the existing founder hub. Its navigation wraps on small screens, preserves existing direct routes and uses 44px touch targets. The existing company directory links to `/admin/companies/:companyId`, where the new diagnostic appears alongside existing lifecycle history. The founder hub remains English, matching its current convention. Customer EN/ES communications are unchanged.

The browser's founder capability only controls presentation. Every public query and every internal scan page verifies the existing staff session, claimed-user binding and active `platformAdmins` entitlement through `lib/sessionAuth.requireSuperadminSession`. Email, ordinary owner role, client identity, a forged `isSuperadmin` field or complimentary access grants no founder authority. Query-based action authorization deliberately avoids the action session helper that touches last-used records. Read-only screens add no audit event, session touch or business mutation; existing administration audit behavior remains unchanged.

The complete report runs only after an explicit button press. It enumerates bounded pages, returns complete totals only, and labels its beginning/end read interval. There is no persisted aggregate, automatic repeated scan, live Stripe call, atomic snapshot claim or independent entitlement model. Authentication is rechecked for each page and before returning; a changed release-control projection discards the result. A failed refresh clears old totals, duplicate in-flight clicks are suppressed and identity/capability changes discard pending results.

## Metric matrix and exact sources

All access classification uses `companySubscriptionEligibility`; raw status is never substituted for canonical identity/evidence. Server time evaluates existing deadlines. Time-window counts are diagnostic projections, not new grace or entitlement rules.

| Display | Source and interpretation |
| --- | --- |
| Companies examined / relevant companies | Enumerated `companies`; relevant means a stored Stripe customer/subscription/status, identity marker, current Checkout pointer, unused/used trial marker, prior-paid marker or explicit complimentary entitlement. Companies without these are counted separately. QA-marked companies are included and separately labeled. |
| Active / trialing / grace / restricted / complimentary / unresolved | Exclusive partition of relevant companies using canonical state/source. Full Stripe access is split by stored trialing versus active. Explicit complimentary source takes precedence. Raw active without verified identity stays unresolved; raw canceled without verified identity is not classified as verified canceled. |
| Verified canceled raw subscriptions | Verified identity plus raw `canceled`, an explicitly overlapping diagnostic rather than another primary bucket. It does not prove paid history. |
| Strict restrictions / effective writes unavailable | Canonical denial while `enforced`, versus the existing helper's effective operation-write result. Shadow projections are explicitly labeled and cannot be mistaken for newly enforced Phase 3 restrictions. |
| Grace deadline within 24h | Existing canonical `graceExpiresAt`, only while canonical state is grace; no independently calculated grace episode. |
| Scheduled cancellation / expiration within 7d | Existing explicit cancellation timestamp or normalized period end when cancellation-at-period-end is set, with verified identity and a future date. Upcoming expiration also includes the stored trial end of a canonical full Stripe trial. A company is counted once per expiration metric even if dates overlap. It is not a promise of conversion, charge or future access loss for complimentary access. |
| Projected inactive with retained record types | Canonical denial plus presence of at least one of seven indexed record types below. Includes unresolved projected denial; does not claim that strict restrictions are activated or that every inactive company has been fully inventoried. |
| Identity conflicts / evidence-reconciliation concerns | Existing conflict, unresolved reason, uncertain delinquency evidence or stored subscription lacking customer binding. No invented “last successful reconciliation” or live-provider freshness score. |
| Checkout investigation | Existing persisted attempts: unknown provider outcome; expired reserved/creating lease; open record with missing binding/expiry or expired provider window; completed record lacking subscription/verified consent. Missing-company references are counted separately. These are stored investigation flags, not authority to replay or create another subscription. |
| Failed / rejected / unknown / missed / accepted notices | Exact persisted `subscriptionNotices.status`. Accepted is provider acceptance, not delivery. Review includes those first four statuses, expired claimed leases and pending records whose delivery window expired. These are records, not unique customer totals. |
| Captured recovery/reactivation notice records | Matching durable `signal.kind` and notice kind in existing Phase 4A notice records. Capture/delivery may have been disabled; zero does not prove no recovery occurred. A signal proves an observed transition, not present access or successful email delivery. |
| Captured reactivation history records | Existing `subscriptionLifecycleEvents.kind === "Customer reactivated"` records captured by the existing verified lifecycle observer. Can overlap reactivation notices; never add both into a fabricated total. Existing company lifecycle history remains available for dates/context. |

The report scans companies in pages of 25 and notices, lifecycle events and Checkout attempts in pages of 100. Each company uses existing entitlement lookup plus seven indexed existence reads, each capped at one record. Checkout-company checks are bounded by the 100-record page. Only finite count keys and one current page are retained in action memory. The action stops after an eight-minute read budget without returning partial totals. This is an explicit whole-platform report made of bounded transactions; runtime/cost still grows with company/history volume. Use paginated company diagnostics when a complete report cannot finish. It is not an always-on analytics pipeline.

## Company diagnostic states and bounds

| Area | Read-only display and source |
| --- | --- |
| Identity/access | Canonical identity, raw status, canonical reason/source, current enforcement, effective operations/workspace, grace/restriction/cancellation dates from existing company facts and eligibility helper. Customer/subscription references show only the final six characters. |
| Evidence/reconciliation | Entitlement-established, verified delinquency start, canonical event/read watermark and stored `subscriptionVerifiedAt`. The latter is updated by changing reconciliation, so an old/missing value alone does not prove recent failure. A matching notice snapshot is historical pricing/context, never replacement access authority. |
| Trial history | Stored prior-paid, consumed, unused-marker or unknown with their dates and stored trial end. None establishes current Checkout eligibility; fresh inventory, obligations, trial history and capacity still require authorized Phase 2 recovery. |
| Checkout | Only the current company pointer's attempt, after verifying company binding. A missing/foreign pointer is flagged and never exposes the referenced foreign record. No owner email, URL, lease token, customer-id fingerprint or payload is returned. |
| Notices | Company-bound accounts paginated 10 using the added optional-company index, then notices paginated 25 using existing account index. Every requested account must belong to the selected company. Unbound/pre-provisioning accounts are not attributed by guesswork. Safe status, timestamps, attempt counts and redacted provider reference only. |
| Calendars | Existing company index, 10 per page. Saved enablement, stored subscription suspension, future recovery generation floor and safe sync dates/status. Feed URLs, tokens and provider error text are excluded. Actual `restrictedOperations` projects the current subscription generation gate separately; other automation/classification rules still apply. |
| Existing work | Existing company/status index, 10 per page in `in_progress`, `submitted` or `rework_requested`. Actual `existingWorkDecision` distinguishes verified continuation, insufficient historical execution, unknown restriction boundary and otherwise-authorized current access. No owner/admin unlock, backdating or proof fabrication. This is not an inventory of jobs in every status. |
| Microsite | Existing publication helper (including legacy default), slug validation and `restrictedOperations` distinguish saved publication from effective public availability. Saved configuration is never changed. No automatic republishing. |
| Retained account | Seven bounded presence checks: jobs, properties, client relationships, company resources/documents, calendar definitions, saved microsites and commercial accounts. Connect linkage is shown as a boolean. Presence is not a complete asset count, connectivity guarantee, backup manifest or verification that records can be restored. |

Panels refresh through a query nonce; the caller supplies neither trusted time nor eligibility. Dates are explicitly UTC. Tabs expose pressed state, selectors have labels, loading/error messages use status/alert regions, cards wrap and long values break. Focused jsdom tests verify these semantics and wrapping/touch classes; they do not certify physical-device layout or deployed journeys.

## Retention and safe investigation

Founder-approved subscription policy is indefinite retention: subscription inactivity creates no automatic deletion, document/media purge, company/user archival, fixed deletion deadline, calendar disconnect or Connect disconnect. This phase adds no cleanup, export, deletion flow, scheduler or retention job. Other existing legal/security/operational cleanup policies are separate and are not disabled or redefined.

The existing public `PrivacyPage.tsx` retention statement retains information while active or as needed to provide service, meet legal obligations, resolve disputes and enforce agreements. Its rights section allows account/data deletion and portable-copy requests through `scrubadubsolutionsllc@gmail.com`, with a reasonable-time response. The targeted existing application review found no dedicated production self-service account/company deletion request flow; this report does not promise automated deletion or export. A separate privacy/security/legal review must handle an actual request, lawful retention and scope. Indefinite subscription retention must not be interpreted as rejecting a valid privacy request. Public wording does not set a mandatory inactivity deadline; whether more explicit retained-account disclosure is appropriate remains a separate founder/legal decision, without rewriting policy in this phase.

No backup snapshot, restore drill, restore-point objective, restore-time objective, media restoration or provider-connection recovery evidence was supplied or independently verified. Retained database presence does not certify backup/restore readiness. Before launch, verify backup coverage, protected storage access, encryption/access controls, retention lifecycle, document/media recovery and an isolated restore exercise with accountable ownership.

The on-screen procedural guidance directs founders to coordinate current provider verification with the authorized owner via existing billing recovery. Existing obligations must not be bypassed with replacement Checkout. Unknown notice outcomes require provider investigation before a separately approved resend; do not delete deduplication records or replay missed lifecycle events. Existing work needs trustworthy admission/boundary evidence, never an override. Calendar recovery remains future-focused, without historical or same-day turnover backfill.

## Validation

- Focused reused Phase 1–4B plus Phase 5 checks: **259 passed across 12 files**.
- After final durable-history addition: **26 passed across 3 diagnostic/hub suites** (14 backend, 8 interface, 4 existing hub cases).
- Backend cases exercise real canonical/operation projections, deadline transition, explicit founder entitlement, six ordinary staff/partner roles, client/forged/revoked sessions, tenant bindings, safe redaction, notice outcomes, retained records, actual work admission, fixed pagination and before/after database/scheduler equality. External fetch is a rejecting spy.
- Interface cases cover explicit report invocation, stale/failing requests, duplicate suppression, capability/token changes, pagination, diagnostic tabs, saved/effective states, notice semantics and mobile-accessible controls. Existing founder hub tests verify the new responsive navigation link.
- Full local regression: **2,962 passed, 1 existing skip** (277 passing files, 1 skipped), using `npx --no-install vitest run --maxWorkers=4 --testTimeout=15000`.
- Both final TypeScript checks passed: `tsc -p convex/tsconfig.json --noEmit` and `tsc -p packages/frontend/tsconfig.json --noEmit`.
- Safe `npm run build:frontend` passed with a process-local synthetic Convex URL; 24 noindex public HTML documents generated. Existing bundle-size and missing TypeScript source-map warnings were nonfatal. The root deployment build was not run.
- Diff whitespace validation passed. Full GitHub CI must pass for the exact published head; its run, commit and outcome are recorded in the stacked PR and final delivery report. No production verification is implied by these local/CI checks.

## Exact file inventory

- `.github/workflows/ci.yml` — enable CI for the Phase 4B base branch.
- `convex/_generated/api.d.ts` — local registered API declarations; no deployed code generation.
- `convex/adminSubscriptionHealth.ts` — explicit read-only complete-report action.
- `convex/adminSubscriptionHealthData.ts` — founder authorization and bounded safe projections.
- `convex/lib/subscriptionHealthModel.ts` — diagnostic validators/counts, no entitlement model.
- `convex/lib/__tests__/subscriptionHealth.test.ts` — backend behavioral coverage.
- `convex/schema.ts` — additive company index on existing notice accounts; no new table/field/backfill.
- `docs/subscription-reliability-v1-phase5.md` — this engineering report.
- `docs/subscription-release-readiness.md` — phase report cross-reference.
- `packages/frontend/src/App.tsx` — founder route.
- `packages/frontend/src/pages/admin/SubscriptionHealth.tsx` — health report and company panels.
- `packages/frontend/src/pages/admin/SubscriptionHealth.test.ts` — focused interface behaviors.
- `packages/frontend/src/pages/admin/SuperAdminPage.tsx` — existing hub navigation and detail integration.
- `packages/frontend/src/pages/admin/SuperAdminHubV2.test.ts` — responsive navigation coverage.
- `packages/frontend/vercel.json` — disable automatic frontend deployment for this branch.

## Unresolved release dependencies

Earlier Phase 1–4B release gates remain binding: isolated provider/deployed recovery and notice verification, existing-account classification and historical trial evidence, retained legacy-work/boundary decisions, calendar restoration review, customer notice ownership/provider delivery and explicit coordinated release approval. Default-off enforcement/reconciliation/communications controls and preview external-side-effect isolation remain unchanged. Adding founder diagnostics does not certify provider configuration or activate customer behavior.

Consequential remaining decisions: whether/when to activate the stack; resolution of individual identity/Checkout/notice/work verification findings; separate privacy/retention disclosure review; backup/restore ownership and evidence. No arbitrary grant or replay control is supplied to bypass them. Deployed mobile/browser verification and production-scale report runtime remain unverified. The existing lifecycle capture window limits historical completeness, and retained presence excludes unenumerated data types. No merge, deployment, actual email, production mutation, environment/Stripe setting change or strict enforcement activation occurred.
