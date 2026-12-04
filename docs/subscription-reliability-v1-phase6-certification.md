# Subscription Reliability V1 — Phase 6 certification

## Status, authority and sources

**Autonomous Phase 6 update:** subsequent founder authorization permits isolated infrastructure/provider testing, synthetic restore and read-only production inspection. The original Phase 6A baseline in §§1–8 is historical; §9 supersedes its unexecuted evidence and authorization statements. Production release remains unauthorized. Recommendation: **NO-GO** until the remaining certification and policy gates are resolved.

**Historical Phase 6A authority (superseded for isolated testing by §9); not release-certified.** Prepared 2026-12-04 from Phase 5 `42f138858e2b2154abcfd06af26da2e0967d5d5c`. No merge, deployment, provider mutation (including test mode), actual email, production configuration change, deletion or enforcement activation is authorized. Future procedures below require separate approvals. Unknown settings are not confirmed deficiencies.

Sources reused: [Phase 1](subscription-reliability-v1-phase1.md), [Phase 2](subscription-reliability-v1-phase2.md), [Phase 3](subscription-reliability-v1-phase3.md), [Phase 4A](subscription-reliability-v1-phase4a.md), [Phase 4B](subscription-reliability-v1-phase4b.md), [Phase 5](subscription-reliability-v1-phase5.md), [release-readiness and Stripe/Resend procedures](subscription-release-readiness.md), [existing admin retention/deployment procedure](admin-subscription-retention-v1.md), [README isolation guidance](../README.md) and [backend-first deployment explanation](cleaner-completion-ux.md). Historical release commands/targets in those documents are not evidence of current deployment state or permission to execute them. No complete code audit was repeated.

## 1. Release inventory

GitHub metadata verified all six PRs open, draft and unmerged. Each current base head matches the preceding dependency. Recheck these heads before a future certification session/release; subsequent changes invalidate affected evidence.

| Phase / PR | Verified head | Base dependency |
| --- | --- | --- |
| [1 / #347](https://github.com/BetterU-World/Scrubadub-App/pull/347) | `4f604e9652b8d45b4d84706af2886dc9aa75f3e8` | main `24b2580a71f9160bc7251085af025896a389941a` |
| [2 / #348](https://github.com/BetterU-World/Scrubadub-App/pull/348) | `e783b966abf27f41230537b6fc40fd6634ac3e19` | Phase 1 head above |
| [3 / #349](https://github.com/BetterU-World/Scrubadub-App/pull/349) | `862d9f8b5933a6011349458e5ea80324546ba4b5` | Phase 2 head above |
| [4A / #350](https://github.com/BetterU-World/Scrubadub-App/pull/350) | `889656065329024e313432984890d21c47150ad0` | Phase 3 head above |
| [4B / #351](https://github.com/BetterU-World/Scrubadub-App/pull/351) | `43f9a6709ab295a975c4c6b6e303d4b5804e44db` | Phase 4A head above |
| [5 / #352](https://github.com/BetterU-World/Scrubadub-App/pull/352) | `42f138858e2b2154abcfd06af26da2e0967d5d5c` | Phase 4B head above |

Phase 1's current head supersedes reviewed `691eb46…`. Local Phase 6A begins at the exact Phase 5 head, on `codex/subscription-reliability-v1-phase6a`, targeting `codex/subscription-reliability-v1-phase5`.

### Additive schema and sequencing

| Phase | Compatibility inventory |
| --- | --- |
| 1: canonical billing | Optional company billing revision, identity/verification/restriction, prior-entitlement, delinquency/uncertainty and trial-end fields. New `subscriptionPaymentEvidence`, indexed by invoice ID and company/subscription/unresolved. Raw Stripe facts remain distinct from derived access. |
| 2: recovery | Optional `subscriptionCheckoutAttemptId`, `standardTrialUnusedVerifiedAt`, `standardTrialUsedAt`, `subscriptionPriorPaidAt`; private `subscriptionCheckoutAttempts` with company/session indexes, frozen request parameters, leases and provider request timestamps. |
| 3: operations | Optional `jobs.subscriptionExecutionAdmission`, `calendarConnections.subscriptionSuspendedAt`, `subscriptionGenerationNotBefore`. No historical proof migration/backfill. |
| 4A: communications | Optional pending company live signals, notice signal/delivery fingerprint and billing snapshot scheduled end; expanded notice kinds and terminal `rejected` status. Existing notice tables/outbox reused. |
| 4B: in-app guidance | No schema addition; frontend consumes updated validated billing projection and owner diagnostics. |
| 5: founder diagnostics | Additive `subscriptionNoticeAccounts.by_companyId` on the existing optional company field; no table, field, backfill or aggregate. |

Existing webhook claims, consent, lifecycle/cancellation/founder history, financial ledgers, Connect links, storage and calendar relationships remain dependencies. Schema acceptance does not classify legacy accounts. Optional new fields do not make an old schema safe once new fields/enum values have been populated.

After separate approval, deploy compatible additive backend/schema/indexes **before** frontend and Vercel mini-site/sitemap handlers. Preserve the existing pre-merge backend-readiness requirement: merging to `main` can trigger automatic production frontend publication. Inspect the actual Vercel root/build command and target/deploy-key scope first. GitHub CI does not deploy Convex. Root `npm run build` invokes `convex deploy` and is prohibited as validation; `npm run build:frontend` is the safe local build. Neither deployment nor merge occurred here.

### Configuration gates

| Exact control | Existing behavior and certification boundary |
| --- | --- |
| `SCRUB_ENABLE_SUBSCRIPTION_RECONCILIATION_V1` | Exactly `true` enables gated canonical scans/refreshes. Reconciliation reads Stripe and writes Convex. Off does not disable signed ingestion, explicit recovery or the targeted identity-review reconciliation path. |
| `SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1` | Exactly `true` enables strict canonical/Phase 3 policy deployment-wide. Off preserves separately named legacy write/route compatibility, not strict new-work denial. No company/cohort/percentage gate is proven. |
| `SCRUB_ENABLE_SUBSCRIPTION_NOTICES` + `SCRUB_SUBSCRIPTION_EMAIL_OWNER` | Requires `true` plus `scrub` for SCRUB customer notice ownership/delivery. Restriction/end notices additionally require current strict restriction. Keep off/unset until approved. |
| `SCRUB_DISABLE_EXTERNAL_SIDE_EFFECTS` | Explicit kill switch blocks Stripe, webhooks (503), mail, external calendar fetches and private Blob reads; localhost `APP_URL` also disables side effects. Broad production use would affect collection/Connect too. |
| `SCRUB_PREVIEW_DISABLE_RECURRING_JOBS` | Deployment-time opt-out must be exactly `true` together with explicit external kill switch, or cron module evaluation throws. Unset registers the normal nine jobs. Provider-enabled testing cannot claim this remains a valid preview-isolated configuration. |
| `SCRUB_ENABLE_LIVE_INVOICE_PAYMENTS` | Separate existing live collection gate; test mode and external kill switch still apply. Subscription rollback must preserve financial continuity. |
| `SCRUB_SUBSCRIPTION_LIFECYCLE_LAUNCH_AT`, `SCRUB_FOUNDER_STRIPE_LAUNCH_AT` | Existing fixed UTC observation/notification cutoffs, not access gates. Preserve established values; do not backdate/advance them to replay history. Actual production values unknown. |

Safe with gates disabled: report/source review, documentation/JSON checks, prior synthetic evidence review, local policy tests/typechecks/frontend-only build with synthetic URL, and `node scripts/verifyWinnerBilling.mjs --dry-run` (exits before Stripe client construction). Runtime checks are not repeated in this documentation phase. Read-only founder projections in an already authorized isolated kill-switched deployment can inspect stored facts; they do not certify providers. Owner recovery, scans, signup/login, webhook replay and provider scripts without dry-run are not read-only production checks merely because enforcement is off.

### Crons and external dependencies

Normal source registry: nine jobs; valid preview opt-out: none. Cadences are source evidence, not deployed scheduler/throughput certification. Existing resource/media/presence cleanup is separate from subscription inactivity.

| Job | Cadence | Internal target |
| --- | --- | --- |
| `hub-presence-retention` | 15 minutes | `adminPresence.prune` |
| `calendar-sync-tick` | 15 minutes | `mutations.calendarSync.cronTick` |
| `expired-resource-upload-intents` | 15 minutes | `mutations.resourceUploadIntents.cleanupExpired` |
| `expired-microsite-media` | 15 minutes | `micrositeMedia.cleanup` |
| `operational-email-recovery` | 5 minutes | `operationalEmailDelivery.recover` |
| `subscription-notice-reconciliation` | 4 hours | `actions.subscriptionNotices.scan` |
| `subscription-canonical-reconciliation` | 4 hours | `actions.billing.reconcileSubscriptions` |
| `subscription-notice-delivery` | 5 minutes | `subscriptionNotices.tick` |
| `founder-email-delivery` | 1 minute | `founderNotifications.tick` |

Dependencies: platform Stripe subscription/invoice/Checkout/portal inventory and signed events; separately scoped Connect events/collection; Resend verified sender/idempotency/outcomes; Convex indexes, transactions, server clock, scheduler and storage; Vercel origin/target/HTTP/cache behavior; retained calendar feeds and private media. No current service configuration was inspected.

## 2. Evidence ledger

**T**: verified by local/CI tests for the stated synthetic boundary. **P**: actual isolated provider. **D**: deployed isolated environment. **C**: current production configuration. **N**: not verified. **A**: founder policy approval required. T never implies P/D/C; N is missing evidence, not a confirmed failure. Tested containment can coexist with an unresolved A decision.

| Critical behavior | T: existing evidence | P | D | C | Remaining evidence / decision |
| --- | --- | --- | --- | --- | --- |
| Identity, revision/ordering races, first failure/retries, multi-invoice recovery, exact 72h | Phase 1 actual policy/Convex fixtures, including ±1ms | N | N | N | V01–V03/V07 signed event and server-clock traces. |
| Once-per-company trial, abandonment, historic ambiguity | Phase 2 integration tests | N | N | N | V04 hosted consent/history evidence; A for legacy classification. |
| Checkout collision, lost response, expiration/idempotency | Phase 2 synthetic provider/action tests | N | N | N | V05 real two-tab/provider/old-URL outcomes. |
| Cancel/reverse/end/reactivate, asynchronous payment | Phase 1/2/4A tests | N | N | N | V03/V06; eligibility restoration is not settled funds. |
| Existing completion vs new work, upload/final-write races | Phase 3 guarded mutations | N | N | N | V08 deployed job/assignment trace; A for missing proof/boundary. |
| Walkthrough/no-proof/unknown-boundary containment | Phase 3/4B tests | N | N | N | A: D01–D03; no implicit override. |
| Owner/manager/worker/client/partner/founder authorization | Phase 2–5 backend and React route tests | N | N | N | V09 two-tenant deployed identity/direct-route matrix. |
| Microsite suspension/saved preference, HTTP/media/intake | Phase 3/5 projection/HTTP tests | N | N | N | V10 deployed cache/HTTP/browser evidence. |
| Calendar/recurring races, deduplication, future-only recovery | Phase 3 tests | N | N | N | V11/V12 actual scheduler/fetch/insert; A: D04. |
| Invoice collection, worker/partner settlement, Connect separation | Phase 3 strict financial-source tests | N | N | N | V13 actual Stripe test collection/Connect and deployed screens. |
| EN/ES owner/restoration and neutral stakeholder messages | Phase 4B backend-driven deadlines and jsdom tests | N | N | N | V14 deployed mobile/browser/timezones; mail requires R below. |
| Notice deduplication, suppression, recipient/content identity, uncertainty | Phase 4A real outbox logic, synthetic provider | N | N | N | V15/V16 authorized provider/inbox/scheduler artifacts. Acceptance is not delivery. |
| Complimentary, promotion and winner access | Phase 1/2 and deterministic winner tests | N | N | N | V17 actual configured offer/Checkout/portal/Test Clock matrix. |
| Founder counts, retained presence, redaction and no writes | Phase 5: 14 backend + 8 UI cases and existing hub tests | N | N | N | V18 deployed denied-role/founder and representative-volume evidence. |
| No subscription-inactivity deletion/disconnect | Policy/source and Phase 5 before/after synthetic DB checks | N | N | N | A: D05; a finite observation is not proof of indefinite future behavior. |
| Backup/restore/media recovery | N; presence is not a backup | N | N | N | A: D06; V19 isolated restore, ownership/RPO/RTO evidence. |
| Actual webhook/sender/portal/deployment settings | Source/template expectations only | N | N | N | Completed read-only §5 checklist with account/target/date. |

Latest runtime baseline: Phase 5 [CI run 47416653559](https://github.com/BetterU-World/Scrubadub-App/actions/runs/47416653559), exact head `42f138858e2b2154abcfd06af26da2e0967d5d5c`: native Linux PDF validation, both typechecks, **2,962 passing tests / 1 existing skip**, frontend-only build; matching local counts. The 259 focused subscription tests and 26 final diagnostic/hub tests are overlapping subsets, not extra provider evidence. This baseline is reused, not rerun in Phase 6A.

Future evidence record: scenario ID; named operator/approval; exact backend/frontend SHA; isolated project/provider account and mode; gate values; UTC start/end; server evaluation time; provider Event creation/delivery/processing times; redacted object/Event/request references; expected/actual result; restricted artifact location; pass/fail/inconclusive; remaining decision. Keep raw payloads, secrets, email addresses, session/bearer URLs and customer data out of PRs/chat. An inconclusive test remains N. A concrete failure blocks the affected release gate and needs separate correction/review.

## 3. Founder decision register

Recommendations are not approvals. Explicit acceptance of conservative behavior is required before strict release. A changed exception/policy needs separate implementation review and affected validation; none is supplied here.

| ID / choice | Conservative recommendation | Customer impact | Exact approval needed |
| --- | --- | --- | --- |
| D01: legacy in-progress work without admission | Keep verification-required; do not infer proof from editable status, owner assertion, job age or client time. | Legitimate old work may not complete during restriction; inventory before activation. Historical access and immutable obligations remain. | Founder approves containment/support handling. Any evidence migration requires separately approved provenance, target inventory, implementation and tests, never a generic unlock. |
| D02: missing/ambiguous restriction timestamp | Keep `boundary_review`; no invented boundary/backdating or fresh grace. | Even plausible admission may remain unverifiable; existing fixed obligations still settle. | Founder accepts hold/support disposition or separately approves an independently verifiable source and reviewed migration. |
| D03: walkthrough continuation | Preserve current strict block without admitted-execution equivalent; completed idempotent retries remain harmless. | Unfinished walkthrough may wait for restored eligibility. | Explicit founder acceptance; continuation requires separate evidence/authorization design, not reuse of ordinary job exception. |
| D04: next-UTC-day calendar restoration / 90-day lookahead | Preserve implemented UTC floor, horizon, cutoff/classification/deduplication; recurring uses its distinct current/future policy. | No missed same-day/historical auto-backfill; distant reservations wait. Owners must review upcoming schedules, especially around local midnight. | Founder/product owner confirms UTC boundary, horizon and review responsibility. Changed floor/horizon requires separate code/policy approval. |
| D05: retention/privacy/deletion request | No subscription-driven delete/archive/disconnect; preserve separate lawful privacy/security review. | Inactive records retained; customers need clear request/access expectations. | Founder plus qualified legal/privacy reviewer approves disclosure sufficiency, verified intake, accountable responder and handling policy. Existing Privacy page uses manual `scrubadubsolutionsllc@gmail.com`; no automated deletion/export is promised. |
| D06: backup/restore ownership | Readiness remains unverified until an isolated drill passes. | Recovery gaps may include documents/media and connection configuration. | Founder names owner and approves coverage, protected access/retention, RPO/RTO and separately scoped restore exercise; owner signs evidence. |
| D07: legacy billing/trials, void/uncollectible obligations | Unknown stays unresolved; no blanket comp, trial reset, guessed subscription or debt forgiveness. | Some owners require support and cannot automatically repurchase. | Founder signs private classification/disposition manifest; any provisioning/migration/settlement policy needs explicit scoped approval and provenance. |
| D08: delivery ownership and activation | Keep gates off; distinguish accepted from delivered; retain fixed cutoffs. | Newly activated SCRUB messages wait for approval; prevent overlapping provider purposes. | Founder approves channel/purpose/recipient matrix, observation/stop criteria and exact gate sequence. No historical replay or silent cutoff change. |

Indefinite subscription retention is founder-approved, but it does not reject valid privacy requests or certify backups. Existing public retention wording retains information while active or as needed for service/legal obligations/disputes/agreements; assess disclosure sufficiency separately without rewriting it here. The targeted prior review found no dedicated production self-service deletion request flow; manual intake is the documented route, not a verified end-to-end request procedure.

## 4. Isolated verification matrix

All scenarios below are future, unexecuted P/D work. Prerequisites: dedicated non-production Convex/Vercel projects, separate Stripe test account/sandbox and Connect test identities, no production data/credentials, controlled calendars/assets/users and restricted evidence storage. Approve fixture writes, deployment/configuration and exact mail recipient/count separately.

Modes: **S** = real Stripe test mode; **R** = explicitly authorized Resend test mail/controlled inbox; **B** = deployed isolated browser/device; **M** = manual provider/server/scheduler observation. Fault injection must be labeled injected evidence, not actual provider behavior.

**Clock boundary:** Stripe Test Clock advancement does not advance Convex `Date.now()` or browser time. Record both clocks and actual Event creation semantics. Use aligned current-time provider evidence and elapsed server time for 48/72h, or propose a separately reviewed isolated clock harness; no such harness is supplied. Do not backdate DB/admission evidence. Exact equality is synthetic-tested; deployed requests must bracket the deadline with recorded server decisions, not pretend network arrival can be fixed to an exact millisecond. Clock-misaligned results are inconclusive.

| ID | Specific scenario after separate approval | Expected result / retained evidence | Modes |
| --- | --- | --- | --- |
| V01 | Previously entitled test subscription; positive automatically collected invoice first failure. Record signed `invoice.payment_failed` Event creation, `attempt_count`, invoice parent linkage and prior access. Repeat/reorder failures; add second unpaid invoice. | Trustworthy first failure T0, retries never reset it; missing first attempt/prior entitlement unresolved, initial incomplete Checkout no recurring grace. Multi-invoice episode retains earliest unresolved boundary. | S, M; B for owner |
| V02 | Aligned T0+48h reminder/final-24h guidance; new-work attempts before and at/after T0+72h, including sleeping/offline/stale UI. | Grace strictly before deadline, server denial at equality/after. Mail eligible at deadline with normal five-minute tick latency, never early; strict restriction notice only when strict/current episode matches. Missed windows are not sent late. | S, B, M; R for mail proof |
| V03 | Pay exact outstanding invoices; recover invoice/subscription in either order; replay stale failure; exercise asynchronous payment success/failure. | All known obligations must recover; paid tombstone defeats stale failure. Verified full restores eligibility, not necessarily settled funds. Payment-method update/success URL alone proves nothing. | S, B, M; R for recovery mail |
| V04 | Verified-new company abandons/expires incomplete Checkout; actual trial then early cancel; prior-paid/legacy-unknown company; change owner email/plan/subscription. | Abandonment does not consume unused trial; actual trial consumes once; prior paid no new trial; absent marker/history unknown. Same company/customer retained, ambiguous linkage goes to support. | S, B, M |
| V05 | Same company two tabs/devices; changed plan; interrupt before/after provider commit; retry within 23h and uncertain result beyond it; explicit close/expiry then old URL; foreign legacy open session. | One fenced frozen attempt/key; no duplicate purchase/new key for uncertainty. Cancel-page visit does not expire. Strongly matched close prevents old completion; completion race invalidates stale replacement proof. Foreign/unknown inventory fails closed. | S, B, M |
| V06 | Schedule, reverse, re-cancel same/different end; cross end with delayed webhook; reactivate ended subscription with clean obligations. | Access until verified end; reversal retains terms/trial/discount; fresh inventory/revision protects original-company reactivation. No data reset/second company or fabricated historical live event. | S, B, M; R for lifecycle |
| V07 | Multiple nonterminal subscriptions, missing linked object, cross-customer metadata, equal-time conflict, old event, truncation, timeout/rate limit, reconciliation race; crash/retry webhook claim. | Unresolved/support instead of arbitrary selection; bounded retry/fence, no stale overwrite. Processing duplicate 503/Retry-After, completed duplicate 200; signature always required. Historical repair creates no live notices. | S, M; B for support state |
| V08 | Start job eligible, restrict after admission, finish evidence/submission/review/rework unchanged. Race upload/final commit; change assignment/executor; try planned unstarted/no-proof/unknown-boundary job and walkthrough. | Same proven admitted work under existing role rules; new work/changed snapshot denied. Final writes recheck. Distinct admission/execution-review/boundary-review, no override; walkthrough D03. | B, M; S for billing setup |
| V09 | Two tenants: owner, capability-limited manager, cleaner/maintenance, client, partner owner and founder; direct routes/mobile/stale or revoked session/forged IDs/foreign attempts and notice accounts. | Owner billing only; neutral stakeholders, preserved history/completion/settlement routes and original tenant/capability limits. Explicit active platform admin required for founder; no email/comp bypass. | B, M |
| V10 | Published and explicitly unpublished microsites across restriction/recovery; HTML/sitemap/React/media/PDF, service worker, public tokens/feedback/add-ons/applications and stale-positive intake. | Effective suspension retains saved preference/assets; restores only formerly published valid content. No-store/refresh lease limits presentation, expired positive UI hides until fresh result; new write rechecks. Prior downloaded bytes cannot be recalled; neutral public copy. | B, M |
| V11 | Enabled/disabled calendar, queue claim then restriction, fetch finishing after restriction, final insertion race; recover near UTC midnight; linked job, same-day/past and >90-day checkout. | Final checks/lease containment prevent new restricted snapshots/jobs; retained mappings/credentials/preferences. Only subscription pause clears; next UTC date/horizon/no duplicate/backfill; disabled remains disabled. Observe actual scheduler/fetch/insert. | B, M, S; controlled feed |
| V12 | Recurring range spans past/today/future; restriction between request and insertion; repeat after recovery. | Transactional denial restricted; eligible current/future generation, existing 90-day requested range/date deduplication. No historical replay/schedule deletion; distinguish from calendar next-day floor. | B, M, S |
| V13 | Restricted issued invoice and immutable worker/partner obligation, eligible approved source vs unverified new source; Connect test account/events, collection/reconciliation/refund/dispute where supported. | Authorized existing settlement/correction/reversal survives; no arbitrary new source/debt forgiveness/payout redirection. Connect cannot become platform subscription evidence. No live money; separate live-payment gate and source permissions remain. | S including Connect, B, M |
| V14 | EN/ES owner grace/approaching/restricted/cancel/end/unresolved/restored, valid/invalid timezone; all stakeholder direct routes on desktop/mobile device, keyboard/sleeping tab. | Canonical dates or UTC fallback; owner recovery, neutral nonowner copy without raw status/debt/deadlines; accessible controls and retained routes. Restoration explains retained records, future generation, missed turnovers and verification work; ordinary active load invents no reactivation. | B, M; R for mail |
| V15 | Controlled Stripe billing email/EN-ES locale; duplicate live events, concurrent refresh/dispatch; recover/cancel/change terms/comp before send; recipient/content changes between retries. | One semantic purpose/key; current suppression; no worker/client/profile fallback. Same recipient/content fingerprint per key; changed identity suppresses. Verify actual inbox separately from provider acceptance. | S, R, B, M |
| V16 | Authorized provider acceptance/rejection, safe rate-limit/network interruption/ambiguous result and lease/crash recovery; approved injection where provider condition is nondeterministic. | Failed/rejected/unknown/missed distinct; stable key/content, max five attempts within 23h, ten-minute lease/five-minute recovery. Expired uncertainty investigated, never fresh key/row deletion. In-flight send cannot be recalled; no exactly-once inbox guarantee. | R, M; S for fresh check |
| V17 | Explicit comp, active/trial/discounted and approved winner, all plans. Existing 15-scenario script plus actual hosted Checkout/consent, direct cancellation and winner/ordinary portal. | Comp independent of Stripe/admin status, no purchase required. Full 14-day-plus-six-calendar-month winner award and correct regular-price boundary, no stacked benefit/early loss. Coupon expiry alone is not access expiry. Validate exact approved product/redemption settings. | S, B, M; R for notices |
| V18 | Deployed founder health with canonical/raw mismatch, retained types, old reconciliation date, notice uncertainty, bound/unbound accounts and representative volume; revoke founder mid-report. | Correct bounded counts/overlaps, no partial/live-provider claim or writes/session touch; redaction and denied ordinary roles. Measure eight-minute read budget/cost. Presence is not backup inventory. | B, M |
| V19 | Approved protected isolated DB plus document/media restore, retained configuration, production disconnected. | Integrity, authorization, measured recovery point/time against D06; asset readability; no accidental external mail/Checkout/financial replay. No production replacement. | M; separate restore approval |

Timing assertions for authorized V02/V06/V14–V17 runs reuse Phase 4A policy: initial failure due immediately with a 12-hour window; grace reminder due T0+48h and closed at T0+72h; strict restriction due T0+72h with a one-day window. Trial/promotion warning due end−7 days closes end−3 days; 24-hour warning closes end−1 hour. Annual baseline is renewal−30 days, closed renewal−25 days. Cancellation three-day reminder requires observation at least three days before end and closes end−2 days. Live cancellation/reversal/recovery/reactivation windows are one day, and access-ended uses the trustworthy actual end, not late observation. Dispatch tick latency never extends access or reopens a missed window. Inspect current purpose/suppression and recipient as well as time; do not treat these messages as payment-settlement proof.

Existing `scripts/verifyWinnerBilling.mjs --dry-run` was executed safely in 6A. Without dry-run it creates test clocks/products/prices/customers/promotion/subscriptions, advances clocks and exclusively writes `stripe-winner-verification.json`: none executed here. Its generic multi-redemption promotion does not certify the approved private one-redemption offer. It pins `2026-01-28.clover`; installed SDK default matches, while deployed SDK/webhook versions remain unknown. It is not a general failure/Checkout/Resend harness. Use a fresh approved artifact location, retain failed test fixtures for review, and never repair live subscriptions to pass it.

## 5. Production configuration verification checklist

Read-only plan, not executed. Separately authorize the exact account/project/deployment. Dashboard views or approved least-privilege GET-only clients may record mode, nonsecret/redacted identifiers, presence, version and date. Never expose secret values, bearer URLs or customer mailboxes. Do not substitute application recovery/scan actions: provider GET-based verification can persist Convex facts, and some notice/winner refresh paths can write provider metadata.

| Exact setting / system boundary | Safe inspection | Expected value or acceptance criterion; current status |
| --- | --- | --- |
| Stripe account, `STRIPE_SECRET_KEY`, API version | Dashboard account/mode and secret-manager metadata, deployed package manifest; no key display. | Lab test mode, production explicitly identified. Runtime SDK source default Clover above; deployed account/key/API version unknown. |
| `/stripe/webhook`, `STRIPE_WEBHOOK_ACCOUNT_SECRET`, `STRIPE_WEBHOOK_CONNECT_SECRET` | Dashboard destination URL/scope, signing-secret presence/rotation metadata, event selection/version, existing delivery history. No production Send test/retry. | Correct intended Convex site, separate account/Connect scope. Platform Checkout and subscription created/updated/deleted plus **`invoice.payment_failed` and `invoice.paid`** required. Preserve existing invoice Checkout async/expiry and Connect account/refund/dispute events. `invoice.payment_succeeded` alone is not canonical recovery. Actual settings unknown; older shortlist omission is not proven production omission. |
| `STRIPE_PRICE_SCRUB_SOLO`, `STRIPE_PRICE_SCRUB_TEAM`, `STRIPE_PRICE_SCRUB_PRO`, retained legacy Pro | Price/product Dashboard or GET; compare IDs privately. | Correct recurring monthly USD terms/products; template baseline $34.99/$64.99/$149.99 is not a verified live price. Preserve grandfathered links. |
| Ordinary default portal and `STRIPE_WINNER_PORTAL_CONFIGURATION_ID` | Dashboard/configuration GET; actual journey only in test session. | Approved cancellation timing/collection/support; immediate fee-changing plan updates require separate advance-notice process. Winner portal cancellation/updates disabled during award, protected direct SCRUB cancellation works. Actual capabilities including unpaid recovery unknown. |
| `SCRUB_WINNER_PROMOTION_CODE_ID`, coupon/product/redemption/award metadata | Exact approved ID Dashboard/GET; no redeem/update. | Documented private one-redemption 100% repeating-six-month offer, all plan products, expiry 2027-01-06 00:00 America/New_York. Reconfirm intended offer/date at release. No ID inferred from code text or silent extended-trial substitution. Configuration/Test Clock invariant unverified. |
| Stripe retry/dunning/collection, receipt/email purpose ownership, Terms URL | Dashboard settings/templates read-only. | Preserve approved collection/receipts; avoid overlap with SCRUB-owned confirmation/trial/renewal/access purposes. Correct app `/terms#subscriptions`. Provider retry schedule does not redefine T0+72h. Unknown. |
| Stripe billing email, `preferred_locales`, company/customer/subscription metadata | Scoped authorized customer views, synthetic records preferred; no bulk PII export. | Expected customer binding; first supported EN/ES or English; no arbitrary staff fallback. Provider email is not automatically app-verified mailbox ownership. Maintenance/matching behavior unverified. |
| Resend `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, sender/domain/account restrictions | Domain/DNS verification, key-scope metadata, sender/account views; no send. | Authorized verified platform sender, compatible recipient restrictions; actual SPF/DKIM/domain/account configuration unknown. |
| Resend idempotency/outcomes | Existing provider-ID logs/GET metadata, privately correlated with notice key. | `scrub-subscription-<noticeId>`, frozen recipient/content, bounded 23h retry; accepted distinct from delivered/bounced. Actual behavior not certified; no new delivery-webhook guarantee. |
| Convex target/SHA/schema/indexes, `CONVEX_DEPLOYMENT`, deploy-key scope | Deployment/build/schema/index/function metadata, no function invocation or secret value output. | Intended target, all additions ready before frontend, especially Phase 5 notice-account index. CLI and browser target independent. Current production SHA/schema unknown. |
| Four subscription controls, external/preview flags in §1 | Dashboard nonsecret value/presence inspection, no Set/Delete. | Record actual mode; default-off source is not proof of production-off. Valid preview pairing and intended normal registry. Current values unknown. |
| Convex crons/failed jobs, notice signals/claims, webhook leases | Read-only job/log views; founder stored projections only under explicit access. | Intended nine jobs where normal; due/claim backlog within separately agreed limits. Cadence not throughput proof. No run/replay/clear/mark-complete. Unknown. |
| Existing launch cutoffs, `SCRUB_FOUNDER_EMAIL`, `APP_URL`, `SUPPORT_DESTINATION_EMAIL` | Fixed launch metadata and authorized routing/origin views, mailbox redacted. | Preserve established cutoffs, correct authenticated recovery origin and server-side routing. Unknown current configuration; no historical replay. |
| `SCRUB_ENABLE_LIVE_INVOICE_PAYMENTS`, Connect platform/capabilities/events | Nonsecret flag and Connect Dashboard/restricted logs read-only. | Separate authorized settlement remains operational. No test live onboarding/payment/refund/payout. Current capabilities/configuration unknown. |
| Vercel Git integration/root/build/target, `VITE_CONVEX_URL`, optional `VITE_CONVEX_SITE_URL`, `APP_URL`, protection/cache/rewrites | Project/deployment metadata and already-public headers; no rebuild/deploy/promote. Inspect `CONVEX_DEPLOY_KEY` scope only if configured. | Intended Convex target and HTTPS origin, protected/noindex isolated project, reviewed backend-first build behavior. Branch exclusions source-verified, actual remote project behavior unknown. |
| Storage/`BLOB_READ_WRITE_TOKEN`, calendar credentials, backup coverage | Storage/secret-manager access metadata, backup inventory views; no export/restore/customer feed fetch. | Environment-specific least privilege, retained links, D06/V19 recovery evidence. Credentials never copied. Actual coverage/readiness unknown. |

No setting above is labeled broken without inspection. Confirmed gaps are missing P/D/C evidence and the older webhook checklist's incomplete event shortlist. Later configuration findings require separately authorized correction and affected verification. No legal timing rule is newly certified by this document; use qualified review of the existing disclosures/procedures.

## 6. Separately approved deployment, activation and rollback runbook

Every stage needs named owner, exact SHA/target, approval reference, entry/exit evidence and stop conditions. This is proposed sequencing, not permission to execute it.

1. **Preflight/backups.** Freeze/recheck stack, choose rollback-compatible backend/frontend with additive schema retained. Resolve D01–D08, approve RPO/RTO/coverage/access and complete V19 restore proof. Inventory outstanding attempts/provider operations and financial dependencies privately. Inspect §5 read-only. Stop on wrong target, uncertain live/test boundary, secret exposure or missing recovery evidence.
2. **Passive isolated environment.** Separately approve dedicated projects without production data/secrets. Set preview opt-out plus explicit kill switch before first code push, subscription gates off. Deploy backend/schema/indexes before protected/noindex frontend, verify origin/target/auth/projections. This tier cannot certify blocked providers/webhooks/mail/calendars.
3. **Active provider lab.** Separately approve test-only calls and valid non-local isolated `APP_URL`. Scheduler opt-out cannot validly pair with kill-switch-off. Approve and record the configuration/deployment transition to normal registry for scheduled scenarios, only with synthetic queues/test integrations and reviewed recipients. Never weaken production-connected preview isolation. Start mail off; enable only each isolated gate needed for its approved scenario. Complete P/D matrix and retain failures.
4. **Legacy classification.** Before global strict mode, privately inventory unresolved/conflicting/comp/trial/paid histories and in-flight work, evidence age/provider bounds and D01/D02 dispositions. Read-only provider/provisioning/consent correlation first. Any approved persistence/provisioning/migration needs separate target/provenance/dry-run/review and mutation approval. No absent-field inference, trial reset or fresh grace from expired Event history. Resolve blockers or defer activation.
5. **Production backend readiness.** Separate approval for exact backend/schema/index release and intended live control state; do not blindly overwrite existing settings. Gate-off deployment is still behavior-changing: signed evidence writes, targeted identity refresh, explicit recovery and prospective shadow admission remain. P/D certification is therefore a code-release prerequisite too. Keep old frontend until backend/index compatibility verified; no production test purchase/mail/cancellation. Preserve existing pre-merge readiness requirement.
6. **Frontend and shadow verification.** Only after readiness approve exact stack merge/publication order and actual Vercel command/target. Verify authorized read-only routes, neutral public behavior, owner recovery availability and original history/settlement permissions. Observe canonical versus compatibility states for an agreed period. Old reconciliation dates/page counts do not prove provider freshness. Stop on drift, unusable recovery, index errors or disclosure; no live mutation test is implied.
7. **Explicit gate activation.** Separately approve values, times and order for reconciliation, strict access and mail ownership/delivery. Proposed progression: bounded reconciliation and classification review, then strict eligibility, then certified communications. Assess live-capture/missed-window implications before enabling mail; do not backfill prior transitions. Preserve existing founder/lifecycle cutoffs. Each transition is an explicit production environment write requiring approval. No global strict activation with legitimate unresolved accounts or undispositioned work.
8. **Small monitored rollout.** Architecture proves deployment-global flags, not per-company canary. Small rollout means a small isolated test population/deployment; a later production observation window is still global and needs all-company preflight. No entitlement manipulation masquerading as cohort control. If a true production cohort is required, stop for separate implementation, not invented support. Agree observation duration/volume/stop thresholds using lab evidence; none is certified here.
9. **Monitoring/stops.** Watch unresolved/conflicts, deadline decisions/recovery, work diagnostics, Checkout unknowns/leases/collisions, webhook 5xx/claim ages, provider retry/rate limits, notice unknown/rejected/missed/failed/due backlog, scheduler latency, calendar floors/duplicates, public cache availability, financial collection/settlement and billing privacy. Correlate keys privately. Immediate stop: wrong tenant/recipient, duplicate purchase/charge, erroneous restriction/recovery, broken settlement, destructive change or persistent provider/scheduler failure. Quantitative backlog/latency thresholds and operator coverage must be approved before release.
10. **Controlled rollback.** Under incident approval, stop newly activated notice delivery/ownership and unsafe scans; retain records. Strict-off returns legacy compatibility and can broaden access, so it is not a security lockdown. Coordinate compatible frontend/backend rollback and scoped containment. In-flight provider POST/mail cannot be recalled; reconcile original attempt/key before another request. Broad external kill switch also interrupts webhook/invoice/Connect/calendar service and needs explicit continuity/retry planning. Never fake claim completion.
11. **Preserve/recover.** Keep canonical identity/revision/timestamps, invoice paid tombstones, admission proofs, used/paid trial history, Checkout frozen parameters/leases/keys/provider references, notice handoff/fingerprints/provider outcomes, consent/lifecycle/cancellation history, publication preference/assets, calendar floors/linkage and all obligations. No old unconditional-trial/unserialized purchase path while pending attempts exist. No DB replacement/deletion, override, trial reset, historical generation or subscription/Connect disconnect. Retain safe recovery backend if frontend reverts. Re-enable only after verified cause/outcome, compatible fix, affected checks and explicit approval; never move cutoffs/replay notices to compensate.

## 7. Founder action list and first recommended isolated session

| Priority / group | Next action | Authorization boundary |
| --- | --- | --- |
| P0: Codex without production access | Maintain ledger from supplied attributable evidence, validate docs, prepare scoped session checklist and report concrete gaps. Reuse passing synthetic baseline. | Current documentation scope; new runtime harness is separate work. |
| P0: founder/legal/privacy/operations | Decide D01–D08, name release/support/backup owners, private classification handling and stop criteria. | Written policy decision is not blanket migration/release permission. |
| P0: Stripe test configuration | Approve dedicated test sandbox/account, versions/fixtures, operator and restricted artifact location for V01 and V17. | Explicit fixture/clock/event test-write approval; no live access/change. |
| P0: deployed isolation | Approve separate Convex/Vercel projects, protected origin, no production secrets/data, backend-first deployment and staged cron/kill-switch modes. | Deployment/environment writes require separate authorization. |
| P0: Resend test mail | Approve sender/account, exact controlled recipients/message count and uncertainty/suppression experiments. | Actual mail needs separate permission; Stripe testing does not grant it. |
| P0: backups/restores | Approve recovery objectives/owner and protected database/media restore drill. | Export/restore is not read-only; explicit scope/access required. |
| P0: production release | Authorized read-only configuration/classification first; reviewed migration if needed, backend/index readiness, frontend/merge, then each gate activation. | Separate named production access/write/deploy/merge/activation approvals; none granted here. |
| Optional later | Cohort tooling, richer analytics, walkthrough/legacy exceptions, automated privacy/export flows. | Separate requested scope; not part of certification implementation. |

**First session: Stripe failure evidence and clock feasibility (V01).** Request explicit permission for one separate Stripe test sandbox/account, synthetic fixtures without customer emails, operator and restricted artifact folder; no Resend/live credentials/production data. Verify account mode and reviewed SDK/API version. Review the existing safe winner-script dry-run, while recognizing it is not a failure harness.

In that future authorized session, establish one actually entitled subscription and genuine first failed automatic invoice. Capture signed Event `created`/`attempt_count`, invoice parent identity, prior entitlement and recovery timestamps; compare provider and actual server UTC. Exit criteria: trustworthy T0, attributable provider artifacts and a feasible documented clock plan for later 48/72h. If clocks do not align, mark inconclusive and use elapsed-time observation or propose a separately reviewed isolated harness; never backdate evidence. Start the elapsed window early rather than wait for release day. Once passive deployment is separately approved/ready, deliver only test events to its appropriately enabled isolated endpoint with mail off and observe capture/retry; that delivery also needs explicit session authorization.

Later sessions execute the full winner/hosted Checkout/portal matrix, controlled Resend, deployed role/queue/financial journeys and isolated restore. First-session success certifies only its boundary, not the release.

## 8. Phase 6A execution record

Only this document and the Phase 6A `git.deploymentEnabled=false` branch entry in `packages/frontend/vercel.json` change. The latter is the existing source deployment-safety convention, not a remote setting change or production exclusion. Application code, schema, gates, crons, scripts and CI workflow are unchanged. Current CI PR base filters stop at Phase 4B, so targeting Phase 5 does not request a redundant full regression. The Phase 5 exact-head CI above remains runtime evidence, not a claim that the documentation commit reran it.

Executed checks: six-PR head/base/status verification; focused report/source/template verification for gates, nine crons, webhook evidence events, additive models, API-version alignment and deployment sequence; winner-script `--dry-run` (no provider calls); required-section/relative-link checks; Vercel JSON parse/exclusion validation; diff whitespace checks. No material runtime defect was established. The older incomplete event checklist and global-rollout/preview/clock limitations are explicit certification boundaries.

Not executed: repeated full regression/typechecks/build, remote deployment/configuration inspection, login/recovery, real provider fixture writes, clock advancement, event delivery/replay, email, production access/mutation, backup export/restore, merge or activation. All P/D/C ledger entries remain N until evidence is supplied. Unrelated working-tree artifacts are preserved.

## 9. Autonomous Phase 6 execution record — 2026-12-04

### Authority, provenance and containment

Starting point: #353, `6b59a992d31548899f95260ca0423649c8a80204`. Correction branch: `codex/subscription-reliability-v1-phase6-provider-fixes`, stacked on `codex/subscription-reliability-v1-phase6a`. This section records actual execution under the subsequent Phase 6 authorization, rather than retroactively changing the Phase 6A record. [Sanitized evidence manifest](evidence/subscription-phase6-certification.json) contains result names, limits and SHA-256 hashes of the private local artifacts. Raw provider objects, bearer URLs, passwords, sessions, backups and keys are excluded from Git. Local artifact hashes bind the observations; they are not an independent external attestation.

Dedicated Convex **dev** project `scrub-subscription-cert-6-20261204` / `hushed-ant-607` was empty before the reviewed stack and additive indexes were pushed. It is distinct from production `canny-spider-91` and existing dev `majestic-turtle-198`. Dedicated Vercel project `prj_pSYZj7iFBmD9Ogt3Zrzu8ouNYz3B` is protected, has no custom domain, and its READY preview `dpl_9TXJTFdgBggfzDrEDPUMTa5ZjtFt` targets that backend. Frontend source is the Phase 6A head; backend includes the narrow correction below. An initial request with explicit `target: preview` was interpreted as a production target **inside this new isolated project**; omitted target produced the actual preview (`target: null`). Neither deployment touched the live SCRUB project. Do not count the first deployment as preview certification.

Stripe test key prefix, account identity and `balance.livemode=false` were positively checked before fixture writes. Existing test webhook destinations point only to old dev, whose external kill switch was verified true. New test resources and one isolated webhook endpoint belonged to this session. No live subscription, price, portal, customer, webhook or provider setting changed.

Isolated-only source instrumentation was never added to production source: target-guarded synthetic role/schedule fixtures, a controlled ICS feed, and a mail wrapper with atomic attempt admission/outcome records. Fixture inserts did **not** fabricate admission/payment proofs or historical execution. Production APIs created work admission, approval, trial history, Checkout attempts and actual billing evidence. The mail guard enforced one approved recipient, subject prefix, isolated HTTP links, no CC/BCC/attachments and a 30-attempt cap. The copied schema's extra mail-attempt table and instrumentation hashes are recorded in the manifest. Restore uses that compatible copied schema; this is not a production schema change or a new notification system.

Final lab state: external kill true, preview cron opt-out true, registry repushed with isolation enabled, strict/reconciliation/notices off, ownership disabled, Stripe/Resend/webhook/guard credentials removed from the lab. Only the newly created test webhook endpoint was disabled. The separate restore deployment has no provider credentials and external effects disabled. Synthetic records and evidence remain for review. The approved restricted Resend key remains in the provider account, uninstalled from the backend; the account owner can revoke that specifically named key after evidence review. Existing production/dev keys were not changed. No production merge, deployment, configuration mutation, activation, event replay, email or customer deletion occurred.

### Concrete defect and correction

Actual Stripe returned HTTP 400 when winner cancellation supplied both `cancel_at` and `cancel_at_period_end: false`. Stripe also rejects both keys together when clearing cancellation. This was a provider-contract defect hidden by permissive mocks, not a policy change.

- `convex/lib/winnerBilling.ts`: explicit award-end cancellation now sends only `cancel_at` and no proration.
- `convex/actions/subscriptionRecovery.ts`: owner renewal resumption clears period-end cancellation with `cancel_at_period_end: false`, or explicit-date cancellation with `cancel_at: ""`, never both keys. Existing ownership, inventory, winner, trial and discount checks remain.
- `scripts/verifyWinnerBilling.mjs`: both explicit-date test calls use the valid provider shape.
- `convex/lib/__tests__/subscriptionRecovery.test.ts`: mock rejects mutually exclusive parameters; explicit-date expectation corrected; period-end resumption regression added.
- `convex/lib/__tests__/subscriptionNotices.test.ts`: all award cancellation cases require the corrected exact shape.
- `convex/lib/__tests__/subscriptionProviderCertification.test.ts` and `scripts/fixtures/subscription-certification/stripe-first-failure.json`: three focused tests use allowlisted actual Clover evidence and actual server/lifecycle projections at controlled deadlines.
- `.github/workflows/ci.yml`: adds the Phase 6A PR base to full CI filters. `packages/frontend/vercel.json`: disables automatic source deployment for this correction branch.
- This report and `docs/evidence/subscription-phase6-certification.json`: persistent results, provenance, limits and release dependencies. No application schema, entitlement policy, operational restriction or calendar restoration implementation changed.

### Current scenario ledger

“Verified” below applies to the stated boundary, not every permutation in the original scenario. Partial means the remaining acceptance evidence still blocks a complete certification claim. Existing Phase 1–5 synthetic and exact-head CI evidence is retained rather than repeatedly re-audited.

| Scenario | Current outcome and attributable evidence | Remaining boundary |
| --- | --- | --- |
| V01 | **Verified provider/deployed:** first automatic failed invoice, attempt 1, positive amount, prior paid entitlement, genuine signed Event delivery and provider GET verification. Actual canonical state is grace / verified payment failure with operations permitted after isolated reconciliation. `phase6-first-failure-deployed.json`. | No claim that a Stripe Test Clock advances Convex time. |
| V02 | **Partial:** actual T0 `1796419360000`, deadline `1796678560000` ms; three passing tests replay captured evidence through actual eligibility/guidance/lifecycle code at 48h−1/48h and 72h−1/72h/72h+1. | Real 48/72-hour elapsed transitions and deadline scheduler latency were not observed. No backdating or deployed clock override. |
| V03 | **Partial:** real paid, failure, cancellation and restoration evidence observed through signed delivery/reconciliation; source paid-tombstone/uncertainty tests retained. | Full provider recovery/duplicate/uncertainty permutations and real delayed transition observations remain. |
| V04 | **Verified selected provider/deployed cases:** actual trial starts for 14 days; durable once-per-company use; cancellation leaves returning Checkout trial at zero days. `phase6-trial-once-results.json`. | Hosted completion and all legacy/multiple-evidence dispositions remain. |
| V05 | **Verified eight selected cases:** two concurrent application requests produce one provider session; compatible reuse, plan-change fence, foreign close denial, actual expiration, abandonment retains unused trial, replacement only after closure. `phase6-checkout-results.json`. | Hosted consent/completion, completion-versus-close and ambiguous network outcome beyond the retention fence remain. |
| V06 | **Partial:** actual explicit-date and period-end cancellation/resumption preserve trial/discount/period, ended access restricts, provider-confirmed replacement restores same company. `phase6-cancellation-provider.json`, deployed operations. | Hosted ordinary/winner portal journey and all notice windows are not certified. |
| V07 | **Partial:** genuine first failure and provider inventory pass existing canonical evidence handling. | Full external conflict/truncation/rate-limit/crash/replay matrix has synthetic regression evidence only. |
| V08 | **Verified selected deployed flow:** actual start creates admission before actual provider restriction boundary; admitted work pauses/resumes/checks/submits/approves while restricted, proof retained; unstarted and new work denied. | Every attachment/assignment/rework race and legacy no-proof disposition remains; D01–D03 are unapproved. |
| V09 | **Verified selected deployed roles:** 29 combined operation checks include neutral manager/worker/affiliate billing, partner/client foreign billing denial, nonfounder founder-report denial and explicit founder read-only report with no session writes. | Complete desktop/mobile direct-route and revoked-session browser matrix remains. |
| V10 | **Verified selected deployed publication:** public site absent while restricted, saved publication retained, restored only with verified access. Initial colliding synthetic slug was corrected via normal owner upsert; no app defect. | Full HTML/sitemap/media/PDF/token/service-worker and stale-cache browser matrix remains. |
| V11 | **Verified selected deployed calendar:** real controlled feed fetched/parsed; fetched-before-restriction results rejected in final transaction without snapshot writes; recovery floor is next UTC date; actual fetch/process succeeds, owner-classified future job created, repeat classification deduplicates. Eight final passing automation checks. | First classification correctly returned not eligible because fixture lacked an enabled automation rule; normal owner upsert fixed fixture. All midnight/horizon/disabled and background race permutations remain synthetic-only. |
| V12 | **Verified deployed generation:** past dates clamped, three current/future jobs generated, repeat yields three duplicates, restricted generation denied, restoration adds only missing future work. | Fixture is a prepared synthetic active commercial account, not a certified customer proposal acceptance journey. |
| V13 | **Partial:** actual v2 test merchant creation/refresh, platform subscription state unchanged. Collection readiness not established; kill switch prevented test collection after lab quiescence. `phase6-connect-results.json`. | No Connect onboarding completion, charge/settlement/refund/dispute or all obligation flows certified. Separate production collection gate is absent/off; do not enable it to pass certification. |
| V14 | **Partial:** existing EN/ES behavioral tests plus actual owner/neutral role projections, restored same-company configuration and operation behavior. | Browser protection/session tooling prevented complete keyboard/mobile/deadline/sleeping-tab journeys. |
| V15 | **Partial:** production message renderer/transport sent ten kinds × EN/ES exclusively to approved inbox; all 20 unique provider IDs later reported delivered. Same-key repeat returned same provider ID. | Samples do not certify automatic lifecycle capture/outbox/scheduler dispatch, current recipient suppression races or human content inspection. |
| V16 | **Partial:** actual 21 send attempts, 20 unique accepted/delivered; stable-key dedup observed, all attempts/outcomes retained. | Rejection/bounce/rate-limit/network ambiguity/lease recovery remain synthetic-only; no uncontrolled provider fault injection. |
| V17 | **Verified provider matrix:** 15 Solo/Team/Pro × standard/promotion/cancel-trial/cancel-promotion/change-plan scenarios. Reused first two successful cases; corrected and ran remaining 13. Full award duration and regular-price boundary passed. | Generic synthetic promotion is not the unconfigured approved private winner offer/portal. Hosted acceptance and exact production offer settings remain. |
| V18 | **Verified selected deployed founder report:** complete bounded counts, owner/staff/partner denial, explicit platform admin and no auth-session write. | Representative production volume/eight-minute budget and revoked-admin mid-report remain unmeasured. |
| V19 | **Verified synthetic restore, partial release evidence:** 474 documents and one linked PNG exported/imported into separate dev `strong-dove-197`. Ten selected table sets match; restored worker can read authorized form and cannot read founder report; normal owner photo query resolves identical restored bytes. `phase6-restore-results.json`. | Import plus verification took 36.49s; this excludes earlier export/provisioning and is not production RTO. Production DB/Blob/external credentials, backup retention/access and D06 RPO/RTO remain unverified. |

The original full V01–V19 matrix is deliberately not marked wholly passed. Raw automation history retains the initial fixture-only failed expectation and subsequent correction, rather than hiding it. Initial generic declining card could not attach; the documented attachable failure method produced the genuine event. Initial snapshot export completed but the Windows Node CLI asserted on shutdown; the existing ZIP was retained and successfully imported, without repeating snapshot creation or replacing existing data. These are test/setup/tool observations, not masked application defects.

### Actual mail and founder inbox checklist

Founder approved only `scrubadubsolutionsllc@gmail.com`, maximum 30 actual attempts, synthetic data, `[SCRUB TEST]` subjects, isolated links and no production communications. Existing dev Resend key matched production, so it was not copied. Founder separately authorized a new **send-only, verified-domain-scoped** key named `SCRUB Phase6 Certification 20261204`, installed only in the guarded lab and removed at quiescence. No key secret was committed.

**Final: 21 attempts / 30 authorized; 20 unique accepted; all 20 provider-reported delivered.** One deliberate retry reused the original provider message ID. Provider delivery is not a claim of human reading, exact inbox placement or exactly-once delivery. No further sends are scheduled. Automatic SCRUB lifecycle ownership/delivery remained disabled throughout.

Please inspect one English and one Spanish message for each row below. Every subject starts `[SCRUB TEST]`; confirm language, synthetic company, readable dates and recovery links pointing only to the isolated Vercel origin. Do not submit test payments or production credentials from these emails. This inspection can be consolidated; it did not block independent technical work.

| Message kind | Expected content to inspect in EN and ES |
| --- | --- |
| payment_failed | Payment needs attention; verified grace guidance without promising successful payment. |
| grace_reminder | Approaching grace end, canonical deadline and recovery action. |
| restricted | Operational restriction, retained records and owner recovery. |
| cancellation_scheduled | Scheduled cancellation and verified access end. |
| access_ended | Actual end of access and available recovery. |
| cancellation_reversed | Cancellation reversed; existing terms preserved. |
| payment_recovered | Provider-confirmed recovery, no independent payment promise. |
| reactivated | Restored access and operational review guidance. |
| trial_24h | Trial ending warning; distinct purpose despite similar benefit-end subject. |
| promotion_24h | Promotion ending warning; do not confuse discount end with access end. |

Provider outcomes and subjects are retained in `tmp/phase6-mail-delivery-observation.json`; attempt order/provider IDs are in `tmp/phase6-mail-results.json`. Raw messages/session data are not repository artifacts. No automatic retries beyond the explicit guarded dedup test occurred.

### Current production observations versus unknowns

Read-only inspection confirmed: production notices false, ownership disabled, strict/reconciliation variables absent (source defaults off); `APP_URL=https://scrubscrubscrub.com`; lifecycle launch `2026-12-02T19:25:00Z`, founder cutoff `2026-11-21T06:00:00Z`. Preserve both cutoffs. Winner promotion/portal configuration and live invoice-payment gate absent. Absence of these optional/activation settings is not permission to populate them or proof of a broken current business flow.

Live account is US with charges/payouts enabled; current recurring monthly USD Solo/Team/Pro are 3499/6499/14999, legacy Pro 24900. Both live webhook endpoints use `2026-01-28.clover`; subscription endpoint includes `invoice.payment_failed` and `invoice.paid`. Thus the older incomplete event checklist is a documentation gap, **not** a missing live event configuration. Ordinary portal is active, cancellation at period end/no proration, updates disabled, payment-method/email and invoice history enabled. Portal business terms/privacy URLs are null; this does not establish the overall business/Checkout disclosure configuration. Resend sending domain is verified. No provider settings were changed.

Live Vercel project remains `prj_eFMn7HtJv6BizeXXa8ETsPvIjZIm`, ready main commit `24b2580a71f9160bc7251085af025896a389941a`. Main was refreshed and verified an ancestor of this stack; `git merge-tree --write-tree HEAD origin/main` reports no conflict (no merge performed). Existing stack heads remain those in §1, with #353 on #352. Actual remote build/root fields and encrypted frontend target values were not certified by the normalized metadata interface. Production bounded scheduled-function sample (30) was successful, not complete scheduler health or evidence that the Phase 6 stack is already deployed. Dunning/retry/email ownership details, production classification, backup/media coverage and approved legal disclosures remain outstanding.

### Final validation gate

Previously completed focused validation reused: recovery/notices **81 passed**; provider deadline/evidence suite **3 passed**. Both TypeScript checks passed (`npm run typecheck`); safe frontend-only build passed (`npm run build:frontend`, 24 generated public documents). Full local regression passed: **2,966 passed / one existing skip, 278 passing files / one skipped file (279 total)** in 467.49 seconds. The final invocation was `npx vitest run --maxWorkers=2 --exclude 'tmp/**' --exclude '.worktrees/**' --exclude '.email-review/**'`; these exclusions contain no configured test paths. Default local parallel execution encountered resource pressure and one unrelated timeout; its isolated `clientResources` suite subsequently passed all four tests without assertion/timeout changes. Earlier quiet runs were interrupted during investigation; quiet output alone was not proof of an application deadlock. The final bounded fork run completed. GitHub runs the unchanged `npx vitest run` on Linux/Node 20; local Node is Windows 24.13.1. Both typechecks, safe build, whitespace, all 19 scenario/eight decision rows, artifact redaction and mail-cap checks passed. Root deployment build was never run. Runtime commit `d289ade6a26387d82f42c97e514d28aa0c79bfdb` passed [full GitHub CI run 47437428477](https://github.com/BetterU-World/Scrubadub-App/actions/runs/47437428477): native Linux inspection, both typechecks, full regression and frontend-only build. The later report commit changes only this document and its evidence manifest. Latest exact-head GitHub CI is linked in [draft PR #354](https://github.com/BetterU-World/Scrubadub-App/pull/354); its final validation record supplies the latest run outcome without treating a later documentation-only commit as a new runtime change.

### Remaining founder actions and release recommendation

**NO-GO for production release/strict activation/customer mail.** The provider contract defect is fixed; the remaining gaps are not silently resolved by that correction.

1. **Policy owner:** approve D01–D08 explicitly, including no-proof/boundary-review/walkthrough work, UTC restoration, retention/privacy support, backup owner/RPO/RTO, legacy billing obligations and channel ownership. No owner override or bulk trial/comp reset was added.
2. **Authorized production operator:** privately classify actual unresolved/legacy accounts and in-flight work against canonical/provider evidence before deployment-global enforcement. Approve any necessary migration separately with target manifest and provenance. No customer records were exported for this certification.
3. **Provider/account owner:** Stripe Dashboard → Billing → Revenue recovery/subscriptions/emails and Customer portal: supply read-only dunning/retry/channel ownership, approved winner promotion/redemption/portal and applicable Terms/Privacy evidence. Confirm intended collection/Connect capability and separate live-payment gate disposition. Do not modify live resources as a test.
4. **Browser session owner/tooling:** provide authenticated access to the protected isolated preview for remaining hosted Checkout/portal, direct-route, keyboard and mobile journeys. Vercel protection and native screenshot/control failures prevented complete execution; no bypass was attempted. Complete real elapsed-time/scheduler and guarded outbox/failure experiments in a newly authorized resumed lab session; existing synthetic tests are not substitutes.
5. **Backup/support owners:** accept the synthetic drill's evidence and establish actual production database, Convex storage and Blob coverage/retention/access/RPO/RTO; approve any production-derived restore separately. Review the 20 message samples together and optionally revoke the single named certification key. No additional mail approval is needed for reading existing messages.
6. **Release owner:** after all gates are satisfied, approve exact coordinated merge/deployment/activation/rollback SHAs and production targets. Merging main may auto-deploy. No production canary-by-company exists; strict flags are deployment-global.

### Prepared command sequence — review only, do not execute without release approval

Use the reviewed coordinated release commit that contains the whole stack and this correction. It does not yet exist on main; the variable is intentionally required rather than guessing a release SHA. Run only in a clean dedicated release checkout. Production deploy key must be supplied by the approved secret mechanism and verified for **canny-spider-91**; never paste it into shell history. Vercel linked project must be independently verified as the live project above. Existing automatic deployment behavior must be confirmed before choosing manual publication to avoid duplicate deploys.

```powershell
# PowerShell 7: stop on failed native commands as well as script errors.
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if ($env:SCRUB_APPROVED_RELEASE_SHA -notmatch '^[0-9a-f]{40}$') {
  throw 'An explicitly approved full release SHA is required'
}
if (-not $env:CONVEX_DEPLOY_KEY) {
  throw 'Approved production deploy credentials must be supplied securely'
}
# Read-only/local preflight; stop if ancestry or target checks fail.
git fetch origin main
git show --no-patch --format=fuller $env:SCRUB_APPROVED_RELEASE_SHA
git merge-base --is-ancestor origin/main $env:SCRUB_APPROVED_RELEASE_SHA
# Dedicated clean release checkout only, after SHA approval:
git switch --detach $env:SCRUB_APPROVED_RELEASE_SHA
npm ci
npm run typecheck
npx vitest run
npm run build:frontend
git diff --check

# WRITE GATES: separate founder authorization for each step below.
# Confirm approved CONVEX_DEPLOY_KEY target, passive control state and backup first.
npx convex deploy --yes
# Wait for additive indexes and authorized read-only backend checks.
# Then approved ordered merges/publication, or this manual alternative ONLY
# after live Vercel link/root/automatic-build behavior is independently verified:
npx vercel deploy --prod --cwd packages/frontend

# Proposed gate order, each requiring explicit approval and observation:
npx convex env set SCRUB_ENABLE_SUBSCRIPTION_RECONCILIATION_V1 true --prod
# Stop for fresh classification/freshness/backlog review before global restriction.
npx convex env set SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1 true --prod
# Only after provider ownership/window/recipient certification and mail approval:
npx convex env set SCRUB_SUBSCRIPTION_EMAIL_OWNER scrub --prod
npx convex env set SCRUB_ENABLE_SUBSCRIPTION_NOTICES true --prod

# Incident approval: stop new SCRUB notices/scans; retain evidence and in-flight keys.
npx convex env set SCRUB_ENABLE_SUBSCRIPTION_NOTICES false --prod
npx convex env set SCRUB_SUBSCRIPTION_EMAIL_OWNER disabled --prod
npx convex env set SCRUB_ENABLE_SUBSCRIPTION_RECONCILIATION_V1 false --prod
# Strict-off can broaden access; only under approved containment/continuity plan:
npx convex env set SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1 false --prod
# Frontend-only rollback to an independently verified compatible deployment:
if (-not $env:SCRUB_APPROVED_COMPATIBLE_FRONTEND_DEPLOYMENT) {
  throw 'An independently approved compatible rollback deployment is required'
}
npx vercel rollback $env:SCRUB_APPROVED_COMPATIBLE_FRONTEND_DEPLOYMENT --yes
```

Before executing any command, require the release SHA/rollback deployment variables to be nonempty and match the approval record; reject any isolated project/key in production context. No `env set` above changes cutoffs, provider prices, consent history or customer classification. Reverting to old main is **not** a certified backend rollback: it can reintroduce unserialized Checkout/trial paths and discard required APIs. Keep the additive schema and safe recovery/admission backend; prepare a reviewed compatible corrective backend commit if needed, deploy that through the same separately approved `convex deploy --yes` step. Do not import/replace a production snapshot as application rollback. Monitoring, stop conditions and retained-evidence requirements in §6 remain mandatory.
