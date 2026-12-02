# Admin subscription visibility and cancellation feedback V1

## Existing architecture and findings

- `companies` remains the canonical billing/entitlement record. `mutations/billing.syncSubscription` maps price IDs, records Stripe status and cancellation flags, and rejects events older than the company's stored Stripe timestamp. This implementation is unchanged.
- `lib/subscriptionGating` and `lib/stripeSubscriptionCompatibility` continue to control writes: active/trialing, explicit complimentary access, existing no-status defaults, and the existing past-due grace policy. A scheduled cancellation is not effective termination or proof that SCRUB access has ended. Read-only access is distinct from losing login access.
- The existing admin `cancellation` metric counts **companies** with `cancelAtPeriodEnd`, `subscriptionCancelAt`, or status `canceled`. It includes scheduled and effective cancellations and can include trials. It does not count historical subscriptions, cancellation episodes, lost recurring revenue, or proven paid churn. The same predicate now powers the directory drill-through.
- Billing offers both `createBillingPortalSession` and direct `cancelAutomaticRenewal`. The latter preserves the verified award end and uses existing `cancellationParameters` with no proration. The restricted winner portal still disables cancellation/plan changes; its configuration checks are unchanged.
- Existing subscription notice snapshots contain some plan/trial/award evidence, not a universal payment history. Existing founder payment facts are verified first-company-payment evidence, not proof that all other active subscriptions have paid. Missing payment evidence stays unknown.
- Founder email already has a private durable outbox, server-side `SCRUB_FOUNDER_EMAIL`, cron dispatch, transactional claims, provider idempotency keys, and conservative accepted/failed/unknown outcomes. The feature reuses it. The general audit log requires a staff actor and is unsuitable for Stripe-originated events.

## Additive schema and identities

Four new tables support observability only:

| Table                              | Purpose                                                                                                                  |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `subscriptionLifecycleAccounts`    | Last strictly newer observed snapshot **per Stripe subscription**, independent of the company ordering guard             |
| `subscriptionCancellationEpisodes` | One request/termination cycle with optional reversal, dates, plan and cancellation-time trial/verified-payment context   |
| `subscriptionCancellationFeedback` | Immutable SCRUB or Stripe responses, optional owner and episode association, provenance and notification handling marker |
| `subscriptionLifecycleEvents`      | Captured activity and meaningful transition identities, with signed Stripe event IDs                                     |

The normal episode key is `subscriptionId:canceled_at_ms`. Stripe's `canceled_at` is a request time, while `ended_at` is effective termination. An explicit new cancel-after-reversal transition within the same Stripe timestamp second adds the signed request event ID to distinguish the new episode. Existing transition event IDs also prevent replayed reversals from affecting the next episode. Meaningful notification keys use episode identity and event type, not only delivery ID. An unchanged update cannot create a new request notification.

When an explicit future `cancel_at` lacks a request timestamp, the signed scheduling event identifies the episode and the request date remains unavailable. An optional per-subscription current-episode reference correlates later updates and termination without substituting an invented date. A reliably matching delayed scheduling event can also associate with an already captured end. An authoritative deletion event can notify from its signed event timestamp even if entity-level historical dates are missing; those fields remain unavailable.

Account snapshots advance only for strictly newer subscription-specific event timestamps. Conflicting equal-time snapshots do not choose an arbitrary winner; reliable `previous_attributes` can still record transitions. Episode end-date/state updates also reject older snapshots. Admin presentation flags disagreement with canonical company billing and hides uncertain current cancellation dates. No ordering guard or entitlement code was weakened.

History observation runs after existing canonical sync, subscription-notice scheduling, affiliate attribution and founder milestone processing. A history transaction failure requests a webhook retry through the existing verified ledger; canonical billing already committed. Email provider delivery is deferred to the existing outbox and cannot roll back subscription state. New functions use the repository's verified owner/platform-admin sessions, not caller-supplied roles.

## Feedback experience and provenance

The existing billing cancellation controls include eleven optional stable SCRUB reasons and an adaptive optional text area (2,000 characters). English and Spanish are supported. The original cancel action remains available; **Skip feedback and cancel** bypasses survey storage immediately. A survey-storage failure does not prevent cancellation. Direct Stripe portal access remains available without survey submission or return to SCRUB.

An authenticated owner can also submit feedback after an observed current cancellation. Cross-company episode IDs, managers, stale/reversed episodes and mismatched owner identities are rejected. Admin records and analytics require the existing platform-admin entitlement and verified session. Text renders as escaped React content and existing escaped email details; no customer HTML is rendered.

Pre-cancellation feedback stores an intent UUID. Only the authenticated billing action can validate it and echo it as `scrub_cancellation_intent` metadata on the matching Stripe subscription. The webhook associates it with an episode only when subscription/company identity and the explicit intent match, and the response falls within the bounded correlation window (30 minutes before request; at most one minute ahead of the signed event). Old intents already linked to another episode cannot be reused. An unmatched intent remains visible as pre-cancellation / correlation unavailable; it is never counted as cancellation.

Stripe `cancellation_details.feedback`, `.comment` and `.reason` are ingested independently. Both response sources survive reversals, new subscriptions, new cancellations and plan changes. Changed responses append; unchanged content within an episode is deduplicated. Native content fingerprints use SHA-256. No source overwrites the other. The cancellation episode, not each response, is the analytics unit. The latest explicit SCRUB reason takes precedence, then the latest Stripe reason, then written-feedback-only. Missing responses never imply a motivation.

The SCRUB input limit does not silently truncate a longer Stripe-native response: native text is preserved as delivered, with insignificant surrounding whitespace ignored for duplicate detection.

## Admin presentation and metric definitions

- Company directory and company records distinguish no subscription, trialing, active, scheduled cancellation, cancelled, past due and other stored states. They show owner contacts and current write-access policy. Directory filtering covers cancellation contributors, trial/active/ended/payment states and awarded access retained after cancellation; sorting uses company creation date. Filters operate on bounded underlying pages, so an empty page can still have a Next page.
- Company details show available subscription start, request, effective end, trial/award end and remaining scheduled period. Unknown historical dates are explicitly unavailable. Award metadata describes the existing Stripe-backed award; it grants no new access.
- The original company cancellation count retains its predicate. Adjacent company counts separately show scheduled, ended and cancellation-recorded-with-award-access evidence. Links open matching directory filters, including existing canceled companies without creating events or emails.
- The billing page adds an episode report with dates (UTC), reason, trial/verified-paid/unknown context, plan and stage filters. Stage distinguishes scheduled, ended and reversed. Payment-related termination is identified only from Stripe's `payment_failed` / `payment_disputed`; other causes remain visible rather than being assumed voluntary.
- Response rate is responding matching episodes / all matching captured episodes, with counts. Unknown historical feedback is separately identified, not silently labeled a known nonresponse. Reason percentages use responding episodes in the filtered cohort, not all customers. No revenue amount is inferred from trials or an active status.
- Reports cover the newest 200 episodes in the date range, then apply reason/context/plan/stage filters. A truncation notice describes the cohort and asks for a narrower date range. Date filtering uses the signed timestamp of the first event observed for the episode; the record also shows the authoritative request time when available. More than 20 response records in one reporting episode fails explicitly instead of presenting incomplete percentages.
- Customer history displays the newest 100 events and 100 feedback records, with a limit notice. Global activity shows the newest 50 captured events by receipt, with event timestamps, context and customer links. No activity is inferred from old company status. Verified conversion activity is available only where existing founder first-payment evidence supports it; trial-to-active alone explicitly remains payment-unverified.

## Founder notifications and rollout

New distinct subjects: Cancellation Requested, Subscription Ended, Cancellation Reversed, Customer Reactivated, and New Cancellation Feedback. All go through the existing founder-only mailbox, branding and outbox. Event emails include identity, subscription/plan, available feedback from both sources, dates, award context, current company write-access policy and an authenticated admin link. Reactivation requires reliable evidence of an ended prior subscription followed by a newly started different subscription; a pending-cancellation reversal is separate.

Reactivation evidence can come from captured prior termination or a pre-sync canonical canceled subscription whose ordering timestamp precedes the newly created subscription event. Reading this optional evidence is isolated from canonical processing failures. A reversal can coexist with a continuing past-due/unpaid/paused subscription; it never implies a successful payment or renewed write access.

Set **`SCRUB_SUBSCRIPTION_LIFECYCLE_LAUNCH_AT`** to a fixed, approved UTC rollout instant in the exact `YYYY-MM-DDTHH:mm:ssZ` form. Missing/invalid boundaries disable new lifecycle/feedback emails while history capture remains available. Do not move this boundary backwards to replay history. Existing `SCRUB_FOUNDER_EMAIL`, email provider settings and outbox cron remain required. The existing founder signup/payment cutoff is independent and unchanged.

Original cancellation emails do not wait for feedback. Responses already present are included and marked handled. New meaningful late feedback queues one separate feedback notification keyed to its immutable response record; unchanged responses and duplicate deliveries do not resend either email. Historical native feedback is suppressed unless an explicit new feedback-field change supports treating it as newly provided. Reconciliation must always use historical suppression. Failed/unknown provider outcomes retain the existing conservative non-resend behavior and need operator review.

**Deployment remains required and has not been performed.** After founder approval: deploy the Convex schema/functions and the frontend together, configure the fixed cutoff and verify the founder mailbox/cron. New tables are additive; there are no required new fields on existing company rows, no migration and no generated files edited by hand. Local types were generated by Convex codegen. The installed CLI's codegen performs remote analysis but does not call `finishPush`; no Convex deployment command was run. Do not use the root `npm run build` for validation: it includes `convex deploy`. Use `npm run build:frontend`.

The draft branch `codex/admin-subscription-retention-v1` is explicitly disabled in the existing Vercel `git.deploymentEnabled` map so publishing this PR does not request an automatic preview. No production branch deployment settings were changed.

## Stripe Dashboard steps — founder approval required

Live portal configuration was not read or changed. The default portal is selected by Stripe when no explicit configuration ID is provided; awarded customers use the separately restricted configured winner portal.

For ordinary customers, first verify in **test mode**:

1. Open **Settings → Billing → Customer portal** and select the configuration used by ordinary subscribers.
2. Expand **Cancellations**. Preserve the existing cancellation timing and proration behavior.
3. Under **Cancellation survey**, enable **Ask customers why they're canceling**, open **Edit survey**, and select the desired reasons (Stripe requires at least two).
4. Save the survey and configuration, then exercise a test subscription. Inspect the signed webhook's `cancellation_details` and confirm reason/comment ingestion and optional skipping.
5. Obtain founder approval before applying verified settings in live mode. **Do not enable cancellation or plan updates on the restricted winner configuration.**

Current Stripe documentation also supports custom survey reasons. This repository pins Stripe 20.x types with the standard cancellation feedback enum; compatibility of newer custom-reason fields/localization is not established here. The SCRUB questionnaire provides the complete requested reason list and adaptive localized text without depending on unverified portal features. Do not replace the hosted portal or change its configuration to force SCRUB questionnaire completion.

Sources checked December 2, 2026: [Stripe cancellation page and survey configuration](https://docs.stripe.com/customer-management/cancellation-page), [portal configuration object](https://docs.stripe.com/api/customer_portal/configurations/object), [subscription object](https://docs.stripe.com/api/subscriptions/object). Repository code remains authoritative for SCRUB behavior.

## Historical visibility and controlled reconciliation proposal

Existing canonical company records are immediately discoverable through the original metric's directory filter. Their missing reasons/request dates remain unavailable. Historical subscriptions no longer linked on the company cannot be recovered from that single snapshot alone. No production reconciliation, backfill, production email test or real-customer cancellation was executed.

If the founder needs older Stripe records, propose a separate read-only, bounded test-mode rehearsal and explicit live approval: select only companies with a linked Stripe customer; list subscriptions and authoritative dates/feedback; produce a dry-run inventory of company/subscription IDs and differences; review the affected records; then import only observability records with `historical: true`, never call `syncSubscription` or alter Stripe. Suppress historical outbox creation, validate tenant/customer linkage, compare before/after canonical billing documents and cancellation counts, and sample episode associations. Risks include unavailable historical reversal cycles, ambiguous feedback, changed API payloads and single-company-subscription selection. Do not infer missing events or execute this proposal automatically. No production reconciliation tool is included in this PR.

## Separate billing architecture limitation

The canonical company still selects a subscription from customer webhook events with a **company-level** ordering guard. Multiple Stripe subscriptions for the same customer can therefore affect canonical selection according to existing behavior. This feature neither selects a preferred entitlement subscription nor fixes equal-second ordering in canonical billing. The new history tracks subscriptions separately and reports uncertainty. Changing entitlement selection requires a separate billing design and approval.

## Manual smoke tests — isolated test mode only

1. As platform admin, open Billing & access → companies with cancellation recorded. Verify every stored contributor is identifiable, and scheduled cancellation still shows writes allowed where policy permits. Check existing canceled records show unavailable historical dates without generating history/email.
2. As a test owner in English and Spanish, check all optional reasons and adaptive text. Cancel with no feedback via both the original cancel button and Skip feedback and cancel. Repeat through the direct Stripe portal without returning to SCRUB. Simulate survey-storage failure and verify cancellation still reaches Stripe.
3. Cancel an awarded test subscription; verify the unchanged award end/no-proration parameters and retained access. Cancel a trial separately; do not treat it as lost paid revenue.
4. Submit SCRUB feedback then cancel; inspect one episode with associated provenance. Deliver the same signed webhook again and an unchanged new update; verify one request email. Add native feedback and verify both sources, one episode, correct primary reason.
5. Add late feedback after the request email; verify a distinct feedback email and no duplicate request. Resubmit identical feedback and replay events; verify no extra email. Inspect both escaped admin and email rendering with HTML-like input.
6. Reverse cancellation, cancel again (including within one timestamp second using fixtures), terminate immediately and at period end, and create a new subscription after termination. Verify distinct episodes/events/subjects and preserved responses. Deliver old/out-of-order events for a different subscription; canonical billing selection remains unchanged while its history is captured independently.
7. Test provider rejection/uncertain delivery and verify billing/lifecycle state persists. Verify a manager, another tenant's owner and unauthenticated callers cannot read admin feedback/history or submit another tenant's feedback.
8. Inspect reason/date/context/plan/stage filters, response denominators and truncation notices. Verify conversion/payment labels require existing verified invoice facts. Do not test with real production subscriptions.

## Validation record

`npx vitest run --maxWorkers=2`: 262 test files passed, 1 skipped; 2,578 tests passed, 1 skipped. An initial unrestricted parallel run was interrupted after resource-related timeouts; the bounded full run passed. After the final missing-date edge-case additions, a focused rerun of lifecycle, signed webhook compatibility, founder correction, bilingual feedback and admin UI suites passed all 82 tests across 5 files. `npm run typecheck` passed frontend and backend checks. `npm run build:frontend` passed and generated 24 public HTML documents. `git diff --check` and staged diff checks passed. Existing build chunk-size/deprecation/missing TypeScript source-map warnings did not fail validation.

Focused coverage includes canonical-access preservation, independent subscription ordering, timestamp collisions, request/end/reversal/reactivation deduplication, native response preservation, explicit-date awarded cancellation with missing request timestamps, provenance, ambiguous/abandoned responses, late alerts, authorization, safe text, and bilingual immediate skipping. No deployed end-to-end smoke test is claimed because deployment is outside this approval.
