# Subscription Reliability V1 — Phase 1

Phase 2 recovery and Checkout integrity are documented in [Subscription Reliability V1 — Phase 2](subscription-reliability-v1-phase2.md). That stacked draft adds no production activation permission. Strict enforcement still requires isolated Stripe verification, existing-account classification, verified recovery and coordinated Phase 3 enforcement/release review; lifecycle communications are Phase 4.

## Scope and release status

Base: `24b2580a71f9160bc7251085af025896a389941a`, verified against remote main on December 3, 2026. No changes to main since the audit at implementation start.

This is the canonical foundation, not full subscription enforcement or a billing recovery UI. No production deployment, mutation, reconciliation, backfill, email delivery, Stripe fixture creation or configuration change was performed. Company/business data retention is indefinite under the approved policy; this change adds no deletion, destructive archival or expiry for those records.

Two independent server-side release gates default off:

| Gate | Effect |
| --- | --- |
| `SCRUB_ENABLE_SUBSCRIPTION_RECONCILIATION_V1=true` | Enable bounded, read-only Stripe retrieval and transactional canonical reconciliation, including webhook-triggered refresh and four-hour scanning |
| `SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1=true` | Enforce derived V1 eligibility in existing backend subscription guards and frontend route eligibility |

Neither gate is set by this PR. Do not enable enforcement until existing accounts have been classified, isolated Stripe verification passes, and Phase 2 makes billing recovery accessible. The schema/code can be deployed in shadow mode separately after approval. Strict enforcement is **not independently ready for activation**. Backend must deploy before the frontend that consumes its derived result. No full restricted workspace is provided here. The existing branch-specific `packages/frontend/vercel.json` deployment exclusion includes this draft branch to prevent automatic preview deployment on push; production branch behavior is unchanged.

An internal identity-review result from a signed subscription webhook can trigger one bounded authoritative customer reconciliation even with the bulk reconciliation gate off. This is necessary to validate legitimate replacement/reactivation rather than leave a returning customer's old terminated subscription linked forever. Equal-time conflicts use the same path. It does not enable a bulk scan, notices or strict eligibility. Provider verification of this targeted read path is required before an approved code deployment too.

## Canonical policy

`companies` remains canonical. Raw `subscriptionStatus`, customer/subscription identity, period and cancellation fields remain Stripe facts. `lib/subscriptionEligibility.ts` derives:

- `state`: `full`, `grace`, `restricted`, or `unresolved`.
- `allowsOperations`, reason, source (`stripe`, `complimentary`, `none`), raw status and scheduled cancellation.
- Verified episode start, exact grace deadline, and restriction timestamp only where established.
- `subscriptionGating` adds enforcement mode, effective backend eligibility, workspace route eligibility, server evaluation time and next server re-evaluation deadline.

| Facts | V1 decision |
| --- | --- |
| Explicit active complimentary record | Full, independent of Stripe status and platform-admin identity |
| Missing status, unverified identity or ambiguous subscriptions | Unresolved; no inferred paid/free entitlement |
| Verified active subscription without unresolved failed obligation | Full |
| Verified trialing subscription with future trial end | Full; includes extended Stripe trials |
| Trial end reached without conversion evidence | Unresolved, unless a verified recoverable failure establishes grace |
| Active/trialing/past_due with eligible verified unresolved failure | Grace strictly before first failure + 72 hours; restricted at equality and afterward |
| Past_due without sufficient first-failure evidence | Unresolved; never start grace from observation time or period end |
| Canceled, unpaid, paused, incomplete, incomplete_expired, unknown status | Restricted; no terminal or initial-checkout grace |
| Explicit scheduled end reached | Restricted at that date even if a webhook is delayed |

The normal period end is used only for a scheduled period-end cancellation, never as failure evidence. Legacy epoch-second periods remain compatible with existing reads; V1 reconciliation and signed event ingestion normalize new periods to milliseconds.

Promotions remain Stripe-backed: ordinary discounted active subscriptions, extended trialing subscriptions and the existing winner cancellation end retain their existing semantics. No new promotion entitlement engine or standard-trial eligibility system is introduced. Coupon expiry alone does not revoke an active Stripe subscription. Complimentary access continues to use `complimentarySubscriptions`, not email, role or account age. Employee invitations now use the same company gate.

## Delinquency evidence and episodes

`subscriptionPaymentEvidence` is an invoice-level evidence ledger, not a parallel billing source. It stores company/customer/subscription/invoice identity, earliest verified first failure and its Stripe Event ID, latest observed failure, paid timestamp, unresolved/conflicting state and whether prior access supports grace. No customer email, card data, raw webhook payload or provider error is stored.

The Clover Invoice `parent.subscription_details.subscription` path and legacy top-level subscription path reuse the existing compatibility helper. Relevant evidence is limited to automatically collected subscription invoices. Positive-amount `invoice.payment_failed` events supply the Event's creation timestamp. An event reporting `attempt_count === 1` establishes the original failure; a later retry alone cannot establish it. The invoice itself has no first-payment-failed timestamp. `created`, `period_start`, `period_end`, `next_payment_attempt` and webhook receipt time are not substitutes.

References inspected:

- [Clover Invoice object](https://docs.stripe.com/api/invoices/object?api-version=2026-01-28.clover)
- [Stripe Events listing and 30-day availability](https://docs.stripe.com/api/events/list)
- [Webhook ordering and retries](https://docs.stripe.com/webhooks)

First-attempt Event creation time is the supported observable failure boundary, with Stripe's second resolution; provider timing/attempt semantics still require isolated Test Clock verification. Backend uses milliseconds and denies at exactly `firstFailureAt + 72h`.

Prior access evidence comes from a signed earlier active/trialing subscription observation, an authoritative Stripe trial start, or a verified positive paid invoice timestamp. An initial incomplete Checkout never receives recurring-customer grace merely for having a failed invoice. Missing first-attempt evidence or missing prior entitlement is unresolved, not another trial or grace grant.

Retries preserve the earliest verified timestamp. Delayed earlier first-failure evidence can only shorten it. The company episode start persists until **all known unresolved invoices for the current subscription** recover, including when the invoice that started the episode pays before a second invoice. Unrelated invoice success cannot clear another obligation. Recovery uses the same invoice's authoritative `status=paid` and `status_transitions.paid_at`; a paid invoice is a durable tombstone against stale failures. A later unpaid invoice can start another episode only after the previous episode resolves. A failure timestamp after the same invoice's paid timestamp is explicit conflicting evidence, remains unresolved, and requires investigation; no second grace is granted.

Uncollectible/void treatment is deliberately conservative: neither is silently treated as payment recovery. Such obligations can remain unresolved pending a founder-approved settlement policy. Raw status active does not clear recorded unpaid obligations; raw terminal status wins over grace. More than 100 unresolved invoices is unresolved rather than an unbounded read or an invented grace window.

No pre-provisioning evidence is attached to an arbitrary company. Setup retrieves Stripe facts as before; later reconciliation can recover available invoice/Event evidence after the customer is linked. Failures older than Stripe's available Event history may be unrecoverable automatically; this does not manufacture a fresh 72 hours.

## Identity, ordering and setup

The existing signed webhook ledger remains the sole event-processing ledger. Subscription-specific lifecycle observation still runs for historical subscriptions even when canonical sync rejects their access update.

- Older canonical event timestamps are ignored.
- Equal-time identical snapshots are no-ops; conflicting snapshots preserve raw canonical facts and mark identity conflict. Event IDs are not sorted to pick a winner.
- A different subscription ID cannot replace an existing canonical ID through event arrival order, even with a later event timestamp.
- Replacement requires a complete authoritative customer subscription inventory. Customer identity and present company metadata must match. Multiple nonterminal candidates, including incomplete/unpaid/paused candidates, are conflicts. A missing linked current subscription is unresolved. One nonterminal candidate plus the authoritative terminal current subscription can support replacement; no candidate is selected by creation date. If all are terminal, retain the known current ID rather than guessing another historical subscription.
- Public account setup cannot replace an established subscription or overwrite canonical facts already established by a webhook.

`billingRevision` is the transactional fence. Reconciliation reads it before provider calls; its mutation rechecks it against webhook/invoice updates. A race aborts and schedules a bounded retry. The subscription event watermark is advanced to at least the **start** of the authoritative read, not the later receipt/commit time, and later equal-time conflict triggers conservative resolution. A delayed event older than that start cannot regress a repaired snapshot. Existing identity conflicts clear only through authoritative reconciliation.

## Interrupted webhook processing

Completed Event IDs still receive 200. A duplicate while the existing five-minute claim is processing receives **503**, with Retry-After 300, rather than falsely acknowledging completion. Stripe can retry after a crash; after lease expiry the same existing ledger allows reclamation. Actual handler failures retain HTTP 500 and failed-claim retryability. Invoice mutations are idempotent and lifecycle/consent/outbox deduplication remains in place.

There is no automatic replay of historical production events and no second webhook queue. This recovery relies on Stripe's bounded automatic delivery retries. After that external retry window, canonical reconciliation repairs supported billing facts; it does not reconstruct every missing historical lifecycle/founder notification. Operational review remains necessary for a permanently failed webhook.

## Canonical reconciliation

`actions/billing.reconcileSubscriptions` reuses the existing paginated company candidate query (50 companies/page), schedules per-customer work two seconds apart and continues the scan after 100 seconds. The four-hour canonical cron is independent of the disabled customer-notice feature. Each worker:

1. Captures company identity, revision and server read-start time.
2. Reads up to 100 customer subscriptions, up to three 100-invoice pages, and up to three 100-event pages of recent failure events. Live/test mode must match the configured key. Truncated subscription/invoice enumeration is unresolved; truncated/missing failure history never grants grace without durable first-attempt evidence.
3. Normalizes only subscription/invoice billing facts, then applies one fenced mutation.
4. Preserves invoice tombstones/episode start, repairs supported drift, and avoids company writes when facts are unchanged.

Provider errors and rate limits use at most three scheduled retries after the initial attempt (1m, 5m, 15m; bounded Retry-After honored). Races get at most three five-second retries. Later cron scans provide another bounded opportunity. No raw provider error is logged. Duplicate customer links fail unique lookup rather than selecting one company's identity. No Stripe POST/update call is made by reconciliation. It does not invoke notice refresh (which can write winner metadata), lifecycle observe, founder producers or customer mail. Historical repair is not presented as a newly verified cancellation/reactivation transition.

These bounds intentionally prioritize safe uncertainty over arbitrary selection. Large histories, provider outages, missing customer IDs, metadata conflicts, expired Event evidence and uncollectible obligations require operator review. A read-only Stripe snapshot is not a lock on Stripe itself; subsequent events/periodic reconciliation handle changes after the read. The revision fence protects Convex writes committed during the read.

## Existing-account compatibility and classification

No production company was reclassified. The six no-status companies in the audit cannot be identified as paid, internal, test or complimentary merely from that absence.

Inspected paths explain why missing status is possible:

- `authActions.signUp` → `authInternal.createCompany` creates an account without a subscription; no paid entitlement is established.
- Public Checkout completes transactional provisioning from retrieved Stripe state.
- Historical/preexisting company records may lack later billing fields.
- QA fixtures have an explicit guarded fixture marker/environment path; never infer a fixture from account age or email.
- `complimentarySubscriptions` is the existing explicit approval mechanism; platform-admin records do not imply free company access.

With enforcement off, preserve legacy backend and route behavior **as separate named compatibility outputs from the server**. This is a documented temporary release boundary, not a permanent free-access entitlement. Canonical V1 still reports these accounts as unresolved. With enforcement on, both backend and workspace consume the canonical decision; unresolved accounts do not receive an automatic entitlement. Do not turn on the gate globally while legitimate unresolved accounts remain or billing recovery is inaccessible.

Founder read-only classification procedure (not executed here): inspect the intended production deployment; privately correlate each unresolved company's customer link, owner/provisioning record, QA marker and existing complimentary record; retrieve the matching Stripe customer/subscription/invoice evidence read-only; record classification and approval reference without exporting customer PII into a PR. Categories:

1. Verified Stripe subscriber/trial/promotion: reconcile existing identity after approval.
2. Explicitly approved complimentary company: use the existing audited provisioning process only after approval.
3. Confirmed internal/QA account: explicit founder disposition using existing entitlement controls where appropriate; no automatic grant or deletion.
4. Incomplete onboarding/no entitlement: retain company and credentials; route to the Phase 2 recovery/onboarding flow.
5. Unknown, duplicate linkage or conflicting subscriptions: unresolved/manual review, no guessed canonical ID.

No blanket migration or new classification mutation is supplied. Reconciliation is repeatable and non-destructive. Standard trial reuse prevention is Phase 2; this PR does not grant or consume another trial.

## Frontend agreement and clock behavior

`App.tsx` consumes the billing query's derived result, not raw status plus a browser-computed grace. Existing role/capability routing remains intact. `useSubscriptionDeadline` uses the relative interval from server evaluation to its next deadline, requests a fresh query with an ignored refresh nonce, and refreshes on tab visibility. The initial nonce is random so a remount does not intentionally reuse a cached time-dependent query. Backend ignores any client notion of current time and evaluates its own clock on every guarded mutation. A sleeping/offline browser or network latency can delay presentation, never extend backend authorization.

During shadow mode only, legacy backend/write and workspace behavior remain separately visible; they intentionally do not claim V1 agreement. The preexisting missing-status backend allowance and frontend redirect therefore remain until approved activation/classification. No new stricter billing recovery lockout is introduced by the gate-off frontend. Exact agreement tests exercise gate-on mode. The gate must remain off until Phase 2 restores owner billing/recovery routes; activation here alone would preserve the old restricted route design, not create a recovery workspace.

## Schema, deployment and rollback

All added company fields are optional: billing revision, identity state, verification/read time, trial end, prior entitlement evidence time, episode start/uncertainty and reliable restriction time. The new invoice evidence table uses indexed invoice identity and company/subscription/unresolved lookups. Existing consent, lifecycle, notices, founder tables and records are retained. No migration is required for schema acceptance; authoritative evidence/classification is required before enforcement.

Deployment order after explicit approval: backend/schema with both gates off; frontend; verify shadow results and recovery dependencies; separately authorize isolated provider verification and any reconciliation launch; classify unresolved accounts; only then consider enforcement approval. Never run the root build as validation: it deploys Convex. Local typechecks and frontend-only build use a synthetic Convex URL.

Rollback first disables enforcement; disabling reconciliation stops future gated workers/scans. Do not delete invoice tombstones, consent/history or company evidence to force retries. Keep additive schema fields/table when rolling code back; an older schema may reject populated new data. Do not roll back by importing a replacement database. No migrations or deployment were performed to validate this branch.

## Verification and deferred work

Synthetic tests use actual exported policy functions, `convex-test`, signed Clover-shaped payloads, mocked Stripe reads and no mail transport. They cover state mapping, complimentary consistency, compatibility, 72h ±1ms, future period end, trial conversion, retries/duplicates/earlier failure, multiple invoices/partial recovery, stale recovered failure, conflicting evidence, initial incomplete Checkout, tenant invoice conflicts, timestamp/identity conflicts, replacement, reconciliation drift/no-op/races, interrupted/failed claims, provider bounds and frontend timer refresh with browser clock skew. These are not actual Stripe Test Clock results.

Before activation, separately authorize an isolated Stripe environment and verify: first failure Event timing/attempt_count on renewal and trial conversion; multiple unpaid invoice recovery and Stripe status resolution; period-end/cancellation fields; genuine retry success; event order/duplicates/crash retry; paid/void/uncollectible distinctions; candidate inventory for replacement/overlap; extended winner trial/cancellation; missing/expired Event history; full frontend→backend eligibility/recovery. No resources or emails should be created without that separate authorization.

Phase 2: owner recovery/billing access, safe authenticated Checkout concurrency and overlap prevention, one standard 14-day trial per company, classified legacy activation, and the approved operation-specific restrictions/completion/financial exceptions. Phase 3: lifecycle customer communications using the existing notice/outbox infrastructure, Stripe ownership/settings verification and production notice activation after approval. Microsite suspension, calendar/recurrence suspension, exports/backups and win-back are excluded here. Preserve saved settings/connections/business data for reactivation; never implement automatic deletion as part of those phases.

## Changed-file inventory

Final local validation: **250 tests passed across 16 focused suites**, with no unhandled errors. Both direct installed-compiler checks (`tsc -p convex/tsconfig.json --noEmit` and frontend equivalent) passed. `VITE_CONVEX_URL=https://synthetic.convex.cloud npm run build:frontend` passed and generated 24 public HTML documents; only the existing large-chunk warning remained. `git diff --check` passed. No root build, Convex push/codegen/deploy, provider fixture creation, production reconciliation or migration was run. Main was reverified unchanged before preparing the PR. These results do not replace the isolated Stripe verification or production release approval above.

| File | Purpose |
| --- | --- |
| `convex/lib/subscriptionEligibility.ts` | Pure canonical policy, release gate and server re-evaluation deadline |
| `convex/lib/subscriptionIdentity.ts` | Conservative current/replacement selection from authoritative customer inventory |
| `convex/lib/subscriptionInvoiceEvidence.ts` | Clover/legacy invoice normalization and verified failure/payment timestamps |
| `convex/lib/subscriptionReliabilityModel.ts` | Optional company fields, evidence validators/table/indexes |
| `convex/lib/subscriptionReliabilityState.ts` | Invoice tombstones, conflicts and unresolved-episode aggregation |
| `convex/lib/subscriptionGating.ts` | Shared canonical backend/presentation policy and explicit legacy release boundary |
| `convex/lib/stripeSubscriptionCompatibility.ts` | Identify the old predicate as legacy-only; retain timestamp compatibility |
| `convex/mutations/billing.ts` | Ordering/identity guards, evidence mutations and revision-fenced reconciliation |
| `convex/actions/billing.ts` | Bounded Stripe reads, targeted identity repair and gated company scan |
| `convex/queries/billing.ts` | Tenant-authorized derived eligibility and cache-busting refresh argument |
| `convex/http.ts` | Signed invoice evidence, targeted refresh and retryable in-progress duplicates |
| `convex/authInternal.ts` | Complimentary-consistent employee check and setup/canonical-state race protection |
| `convex/schema.ts` | Include additive reliability fields/table |
| `convex/crons.ts` | Register the inert-until-enabled canonical scan |
| `packages/frontend/src/App.tsx` | Consume server-derived route eligibility and query refresh nonce |
| `packages/frontend/src/hooks/useSubscriptionDeadline.ts` | Relative deadline/visibility re-evaluation, without browser time authority |
| `convex/lib/__tests__/subscriptionReliability.test.ts` | Policy, evidence, signed webhooks, identities, reconciliation and race integration tests |
| `convex/lib/__tests__/founderStripeCorrections.test.ts` | Isolate scheduled work with fake timers; preserve all founder assertions |
| `packages/frontend/src/hooks/useSubscriptionDeadline.test.ts` | Deadline, recovery cancellation, earlier evidence and clock-skew tests |
| `packages/frontend/vercel.json` | Exclude only this draft branch from automatic deployments |
| `docs/subscription-reliability-v1-phase1.md` | Model, compatibility, limitations, release/rollback and verification report |
