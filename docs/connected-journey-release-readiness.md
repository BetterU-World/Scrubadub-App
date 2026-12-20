# Connected cleaning-to-payment journey — Phase 4

Baseline: merged main e3cfd7478dfb1bf080323d0b246cf529989b4cc1 (PR #385). One frontend-only release PR. No backend functions, schema, permissions, financial mutations, guest authorization, payment reservations, fees or webhooks changed.

## Navigation defect and correction

The founder observed that Commercial billing period → Individual cleaning removed billing=commercial from the URL but left the commercial view visible. Previously residential mode was represented solely by an absent discriminator on the same pathname. Both links now express their mode explicitly: /invoices/new?billing=individual and /invoices/new?billing=commercial. Explicit switches clear job/account parameters from the opposite mode. Legacy job-only and parameter-free URLs still open individual cleaning.

The exact missed empty-query rerender reported in production could not be independently reproduced in either the isolated invoice page or full application shell. The empty-query return path has been removed, and repeated switching, history, refresh and stale-parameter cases pass locally. A founder production smoke check of the originally reported path remains necessary after an approved release; this report does not invent a runtime cause.

A separate stale-selection bug was reproduced against the exact baseline in an actual browser. CommercialBilling initialized account with useState and never updated the URL on selection. Selecting Beta from an Alpha URL displayed Beta while leaving account=alpha, and refresh restored Alpha. Back/forward could likewise disagree with the form. The account selector now reads the current URL and writes an explicit commercial URL on selection. Its existing financial card remounts by the selected account. No new billing operation is introduced.

Native-router regression tests cover owner/invoice-manager access, repeated mode switches, selected job and account entry, stale opposite-mode parameters, back/forward and remount/refresh. Browser evidence demonstrates the baseline account regression and corrected behavior.

## Observed clarity corrections

Selecting a later cleaning on desktop left its review panel 3,199 px above the viewport. The old window.scrollTo call did not scroll the AppLayout desktop overflow container. After an explicit selection, the committed panel now scrolls into its own ancestor containers and receives programmatic focus. It preserves filters and applies to explicit selection only, without taking over ordinary browser history or refresh scroll restoration. A native-router/focus regression and actual desktop/mobile browser checks cover the correction.

- The production owner dashboard had no direct scheduling action in the tested settled state. Add one existing Schedule a cleaning link to Quick Job in its header. The shortcut is hidden under the existing workspace restriction context. Static/demo dashboard behavior is unchanged.
- A guest-eligible residential draft described issuing as publishing to a SCRUB portal. Its helper now explains finalization, separate recipient review/send, and no required customer account. Commercial/portal-only wording remains unchanged.
- The invoice pricing summary exposed raw values such as post_service_quote. Reuse existing localized pricing-source names. Missing historical pricing snapshots do not receive a manufactured accepted-price label.
- The existing client-creation return flow displayed hardcoded English form labels and actions in Spanish. Reuse its existing field/type/status translations and localize the small creation-message set. Client creation, authorization, property semantics and explicit historical confirmation remain unchanged.

## Journey validation matrix

All browser checks use actual application components and real browser interaction with an isolated synthetic ledger and mocked Convex/provider responses. All external traffic is blocked. They validate UI state and navigation, not real provider delivery or reconciliation. Existing backend regression tests run in the complete suite.

| Journey | Browser evidence | Result |
| --- | --- | --- |
| A — Solo owner/new client | Dashboard → Quick Job → location → inline client without enrollment → optional $150 quote → self-assignment → start/complete/approve → synthetic outside-agreement evidence → canonical draft action → review/issue → explicit enabled email action | Passed. Email action was not clicked. |
| B — Existing client | Existing location/client → $125 quote → completion → independent More/Hub → Invoices navigation → Needs attention → selected cleaning → actual-agreement UI → draft → invoice list reopening | Passed. Client/location/amount remain consistent in the synthetic ledger. |
| C — Historical eligible | Saved matching contact → Associate client → normal New client form → return to same cleaning → choose client → explanation/confirmation → pricing workflow | Passed. Association does not make a price accepted or create a draft. |
| C — Evidence-free | Approved cleaning without a saved contact | Passed. Unavailable explanation, no association form or contact-backfill workaround. No eligibility changes. |
| D — Invoice management | All-status default, draft/issued/paid filtering and reopening, candidate text/date search, invalid-date feedback, bounded pagination/scan, job/invoice return, invoice-only manager draft | Passed. Existing invoices reopen without another draft call. |
| E — Accountless customer | Real dedicated entry with synthetic open/read responses, branding, amount/service/pay action, fragment clearing, paid, unavailable, expired, revoked and cancellation states | Passed. No real Checkout or provider operation performed. |
| E — Existing portal | Actual authenticated billing page with synthetic issued/paid invoice responses and cancellation notice | Passed. No checkout initiated. |

A–E affected UI is checked in English and Spanish at 320, 375, 430, 768 and 1440 px. No horizontal overflow or page errors in the completed runs. Separate before/after captures at 375 and 1440 px compare the exact baseline with the correction.

The candidate workspace supports search/date filtering and bounded pagination. Ready/Needs attention apply to the loaded candidate pages, and the existing scan-help/more control is needed when matching records occur later. The invoice history page itself has status filters rather than independent text/date/pagination controls. Its existing company-scoped query returns the full history; server pagination there remains future scaling work. No fabricated pagination claim or unrelated query redesign is included.

Some secondary legacy copy, including the install tip and portions of client-history metadata, remains English in Spanish mode. The changed primary forms/actions are localized. This PR does not become a whole-application translation project.

## Read-only production assessment — 20 December 2026

Vercel production deployment dpl_13jAxhKCog2MhUfWegBwJqAhy7nf is READY and identifies main e3cfd7478dfb1bf080323d0b246cf529989b4cc1. Its public aliases include scrubscrubscrub.com and www.scrubscrubscrub.com. Public GET checks returned 200 for /invoices/new, /invoice.html and the homepage.

The deployed dedicated invoice entry has the exact restrictive CSP in the repository, Cache-Control private, no-store, Referrer-Policy no-referrer, X-Frame-Options DENY, nosniff and noindex/nofollow/noarchive. Normal routes retain the global CSP and normal referrer policy; the guest policy did not override unrelated routes. The guest entry loads its separate invoice bundle.

Production Convex canny-spider-91 was inspected for selected non-secret flags and credential presence only. Secret values were never printed, saved or used for provider calls.

- SCRUB_GUEST_INVOICES=true.
- APP_URL origin is https://scrubscrubscrub.com.
- SCRUB_DISABLE_EXTERNAL_SIDE_EFFECTS is unset; APP_URL is not local.
- Stripe key mode is live.
- SCRUB_ENABLE_LIVE_INVOICE_PAYMENTS is unset.
- TOKEN_PEPPER, STRIPE_SECRET_KEY, both account/Connect webhook signing-secret variables, RESEND_API_KEY and RESEND_FROM_EMAIL are present.

The existing environment policy therefore disables live online invoice payments. Guest implementation/activation and delivery credential presence do not establish payment activation. Do not enable or alter any production flag as part of this PR.

Presence is not evidence that production sender identity, provider endpoint configuration, signing-secret correspondence, merchant_direct_v2 readiness, account capabilities or actual message/payment delivery work. No production records, invoices, messages or payments were created. No successful production invoice access, real delivery, Checkout or reconciliation is claimed. Phase 3A sandbox validation is not repeated or represented as production evidence.

Founder verification still required:
1. Confirm the existing production backend release and PR #385 indexes in Convex deployment history.
2. Verify the actual company uses merchant_direct_v2 and its connected live account meets existing charges/payouts/requirements checks.
3. Verify the production account/Connect webhook endpoints target canny-spider-91 /stripe/webhook with the corresponding signing secrets and no bypass.
4. Verify the production Resend sender/domain and tracking settings. A controlled production email requires separate authorization.
5. Decide whether to authorize the independent live-invoice-payment gate and a controlled production payment check. This task changes neither.

## Automated validation

Focused regression suite: 38 passed, including the subscription-restricted dashboard cases. The initial complete unfiltered local suite passed 3,822 tests with one skipped. Frontend and Convex typechecks, frontend-only production build and git diff checks pass. Final expanded full-suite totals and exact-head GitHub Actions run/job conclusions are recorded in the draft PR description after completion. Local repeated runs use reduced worker counts for host resources.

Synthetic browser evidence comprises connected-owner, invoice-management, customer-state and baseline-comparison runs. Screenshot/gallery artifacts are retained outside the tracked source tree. No real secrets or invoice bearer links appear in those captures.

## Release, rollback and founder smoke

After review and full CI success, deploy only the frontend through the existing Vercel process. No new backend deployment, index, migration or configuration is needed for this PR. Existing Phase 3C backend/index compatibility remains required.

Rollback to the previous frontend deployment. Explicit individual-mode URLs remain compatible with the old noncommercial default. Retain canonical clients, jobs, accepted terms, invoices, delivery grants and backend safeguards. Do not undo financial history or toggle payment/guest flags as an incidental rollback.

Founder production smoke checklist after an approved frontend release:
1. Verify the deployed commit, then switch both invoice modes repeatedly on mobile and desktop, including the originally reported URL-cleared/view-stale case.
2. Select commercial accounts, refresh, and use back/forward. Confirm account and mode remain consistent; do not generate an unnecessary invoice.
3. Follow a controlled owner cleaning through actual pricing agreement, invoice review and explicit issuance. Verify historical blocked guidance and manager restrictions remain intact.
4. Inspect the displayed canonical recipient before any separately authorized send. Open an authorized invoice link in a private browser and verify the customer projection/headers.
5. Only after separate live-payment approval/readiness checks, verify the intended merchant, amount/currency/fee and signed reconciliation on an authorized payment. Never infer paid status from a return URL.

Recommendation: the implementation can be released for founder smoke after review/CI, but the complete scheduling-to-online-payment initiative is not yet verified for Eva. Hold that introduction until the production mode-switch smoke passes and the founder resolves live-payment activation, merchant/provider readiness and controlled production delivery/payment verification. Historical evidence-free recovery remains deliberately unsupported, not a reason to weaken Phase 3C.
