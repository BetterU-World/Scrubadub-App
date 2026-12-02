# Package 2 homepage and Connected Journey

This branch stacks on [PR #333](https://github.com/BetterU-World/Scrubadub-App/pull/333). Checkout, session authority, tenant routing, assessment internals, and Showcase implementation remain in their existing application paths. The public homepage owns its footer at `/`. The shared legal footer still renders on the other signed-out routes.

## Homepage review map

The order is hero, founder connection, six-pillar philosophy, Connected Journey, platform capabilities, industry solutions, business growth, flagged Operations Assessment, pricing, FAQ, final conversion, and footer. The existing BrightSide owner dashboard, owner jobs and client portal compositions are reused as read-only product previews. The journey uses the same fictional company, client, property and worker. Its focused record views adapt the product's workspace and status patterns to fit narrow screens. The inquiry, proposal, schedule, worker submission, quality review, invoice and ongoing client relationship are illustrative states. No portal login, submission, mutation or transaction is involved in the tour.

The six editorial capability stories use the public registry's availability projection. Changes to Package 1's registry add verified public add-ons, property details and history, job timing, rework and approval based on the actual homepage needs. Evidence includes `PublicSitePage`, `PropertyDetailPage`, `JobTimingPanel` and `ManagerJobDetailPage`. Manager permissions depend on responsibility and scope. iCal imports require applicable guest classification and automation before generating jobs. Photos depend on the job; quality review and rework are human decisions. Invoice payment depends on invoice and connected-account eligibility. Worker compensation and outside-payment recording are distinct. Package 1's manifesto and guide are preserved.

The industry section has no new page links. The footer retains the existing legacy industry, legal, contact, login and signup destinations. Modern replacements require the Package 3 ownership and content review.

## Showcase links

Attract and Verify use the general `/showcase` entry. Their Showcase counterparts are descriptive placeholders. With `VITE_ENABLE_DEMO_MODE=true`, implemented direct links serve Convert (owner requests), Organize (owner jobs), Deliver (worker jobs), Get paid (owner financials), and Grow (client home). The capability section additionally links to implemented owner properties and employees. Disabled demo mode points every contextual link back to the public Showcase entry with an accurate label. Ordinary anchors load the appropriate Showcase entry independent of staff session routing. Production demo flag verification remains a release gate. When that flag is off, the existing Showcase entrance remains reachable and its persona deep links depend on the existing flag behavior.

## Vercel Analytics

Journey events reuse `@vercel/analytics`. Each sends at most two approved, low-cardinality properties to accommodate standard Pro. A stage ID maps to its position in `homepageContent.ts`. The handlers never send raw URLs, fixture values, user input, account data, authorization tokens or financial data.

| Event | Definition | Properties |
| --- | --- | --- |
| `connected_journey_started` | First intentional stage selection or journey Showcase click during the homepage mount. No automatic event on page load. | `stage_id`, `navigation_method` |
| `connected_journey_stage_viewed` | Stage selected through navigation or intentionally viewed through its own link on first interaction. Revisits after a transition count. Clicking the already-selected stage again does not. | `stage_id`, `navigation_method` |
| `connected_journey_completed` | First arrival at Grow per run. `sequential` indicates the visitor reached each stage in order from Attract during this run; a jump to Grow counts as a nonsequential arrival. | `navigation_method`, `sequential` |
| `connected_journey_restarted` | Intentional reset from Grow to Attract. | `stage_id`, `navigation_method` |
| `connected_journey_showcase_clicked` | A stage or closing Showcase link was clicked. A fallback reports the general Showcase destination. | `stage_id`, `destination_id` |

Navigation methods are `direct`, `continue`, `previous`, `restart`, and `showcase`. Interaction handlers and local state guard against render, hydration and Strict Mode duplication. Counts measure selected stages and CTA intent. They cannot establish reading time, full exposure, or conversion from a particular stage. Production custom event ingestion and plan eligibility were not verified. [Vercel custom-event limits](https://vercel.com/docs/analytics/limits-and-pricing)

## Pricing, localization and authentication

`HomepagePricing` moves the current plans, promotion phases, checkout links, clipboard status, localized campaign strings and USD formatting together. The section keeps the existing `#pricing` positioning behavior. The English-first homepage uses stable ordered content records. Existing application translations and Spanish pricing presentation remain in place. The assessment section and CTA use the existing availability flag, with current route telemetry preserved.

The shared root continues waiting for the authoritative staff lookup when a candidate credential exists. An active, eligible staff session lands in its existing owner, manager, or worker workspace. With no staff session the public root is available. The existing recovery boundary clears a rejected stored session and redirects to sign-in. Client routes retain their own session branch. The tests exercise root verification, expiry, established owner entry and clear, recovery, manager and worker route coverage, and client sign-out. Browser checks cover public entry, refresh and pricing fragments. Live authenticated roles and real checkout remain outside the local validation environment.

## Local validation

Frontend typecheck, production-mode Vite build and 90 focused tests across 11 suites pass. The existing large JavaScript chunk warning remains. Local Chromium checks covered all seven stages at 320, 375, 390, 768, 1024, and 1440 px with no page-level horizontal overflow. Journey buttons measured at least 44 px tall, and the panel maintained its height between stages. Keyboard activation and focus, direct selection, previous, restart, the native FAQ, the pricing fragment after refresh, and the public Showcase entrance plus seven gated links passed. The browser ran against a local production build with a dummy backend and fictional fixtures.

## Package 4 rendering handoff

Initial React markup contains all stage articles and FAQ answers. The enhanced journey overlays stage layouts to reserve a consistent height, while inactive stages are hidden from interaction and accessibility navigation. The CSS `scripting: none` mode exposes the same articles as a readable sequence and hides controls that require JavaScript. The initial stage is deterministic. Native links and FAQ disclosures remain usable in future initial HTML. The current production build still serves the existing client-rendered app shell.

Before enabling prerendering at `/`, prototype the public-to-authenticated handoff and check valid and expired sessions, refresh, and sign-out for unwanted public flashes. Browser storage alone gives no session authority. Specify the exact initial locale, calendar year and flag values, plus a deterministic promotion snapshot or an independently initialized pricing region. Check no-script rendering, CSS, hydration, preview indexing and raw HTTP on the deployed route when authorized. Maintain the existing microsite rewrites and test service-worker caching on the new HTML.

## Package 3 prerequisites

Check `/platform` and `/solutions` against production tenant records including drafts and legacy sites. Confirm production availability and plan qualifications for each new capability claim. Audit legacy destination content and live routing before replacing footer links, and publish only working destinations. Keep the homepage industry anchors and stable journey event identifiers as successor pages are added.

## Homepage Conversion Refinement V1 — current review map

Supersedes the historical Package 2 section order above. Baseline: latest fetched `main`, release `feebd2495bc4f0142bb79218da1bebeb77d99d22` (PR #336). One cohesive repository change; no production deployment or new infrastructure.

### Section order and destinations

1. Transformation hero: “Run your cleaning business. Don't let it run you.” Credibility eyebrow: “BUILT BY CLEANING BUSINESS OWNERS”. Operating-system positioning remains in supporting copy and the product introduction.
2. Compact three-part founder credibility strip.
3. Six operational pain points and “Cleaning problems. Solved.” transition.
4. Existing product overview, capability pages and Showcase destinations.
5. Owner, worker and client experiences, reusing BrightSide product compositions.
6. Unmodified seven-stage Connected Journey.
7. Existing residential, short-term rental and commercial solution links.
8. Six-pillar business philosophy and authentic founder story. The repetitive standalone growth section is consolidated into this business-building narrative.
9. Time-value calculator.
10. Cleaner-capacity pricing cards and one shared included-features section.
11. Optional Operations Assessment, still controlled by the existing rollout flag.
12. Native FAQ disclosures and final trial CTA. Existing language switcher reused near the footer.

Hero trial CTA: **Start your 14-day free trial** → `/get-started`. Secondary: **See SCRUB in action** → `/showcase`. Hero reassurance reads the Solo price from `convex/lib/plans.ts`. Calculator and pricing signup links use the existing `/get-started?plan=solo|team|pro` mechanism. The final section reuses these two clear actions. No trial/cancellation claims were added beyond the existing 14-day trial. Plans, cleaner caps and recurring display prices use the read-only authoritative helpers; no backend file is changed.

### Calculator contract

`timeValue.ts` imports `planPrice`, `planDisplayName`, `cleanerLimit` and `ScrubPlan` from `convex/lib/plans.ts`; it does not duplicate price or limit configuration. Team is selected initially. Weekly hours default to 5 with a 0–20 range in 0.5-hour steps. Hourly value defaults to $30 with a $10–$150 range in $5 steps. All controls are native, labeled and keyboard operable.

- Monthly time value = weekly hours × hourly value × 52 / 12.
- Annual time value = weekly hours × hourly value × 52.
- Monthly value after subscription = monthly time value − regular monthly price.
- Annual value after subscription = annual time value − regular monthly price × 12.
- Weekly break-even minutes = ceil(regular monthly price × 12 / 52 / hourly value × 60).

Defaults: $650.00 monthly time value, $7,800.00 annual time value, $585.01 monthly and $7,020.12 annual value after Team subscription, and 30 minutes weekly to break even. USD values retain cents so small losses are visible. Zero savings produces negative net value and an explanatory message. The visible disclaimer explains hypothetical assumptions, regular prices, no guaranteed savings and no equivalence to cash savings or revenue. Promotions remain separate in the existing pricing presentation; they are never annualized in the calculator.

### Acquisition event contract and attribution limits

Reuse the existing Vercel Analytics provider and automatic pageviews at `/` for homepage visits. No duplicate custom visit event is added. Existing Connected Journey and assessment destination telemetry remain owned by those components.

| Event | Meaning | Properties |
| --- | --- | --- |
| `homepage_trial_clicked` | Intent to enter signup, including hero, final and pricing links | `placement` (hero/final/pricing/body); `plan` only on pricing cards |
| `homepage_showcase_clicked` | Product exploration outside the Journey | `placement` |
| `homepage_platform_explored` | Platform or capability link | `placement` |
| `homepage_solution_explored` | Industry solution link | `placement` |
| `homepage_assessment_entered` | Optional assessment entry intent | `placement` |
| `homepage_calculator_engaged` | First changed calculator input in a mount | none |
| `homepage_calculator_plan_selected` | Changed plan selection | `plan` |
| `homepage_calculator_trial_clicked` | Calculator signup CTA | selected `plan` |

There are no events for render, hydration, every slider movement, or calculator input values. One engagement event is guarded by a ref; plan events require an actual changed selection. Root click delegation excludes the Journey and the calculator's individually instrumented CTA, avoiding duplicates. No raw URL, hourly value, savings amount, fixture data, personal identifier or sensitive financial information is sent. Repeated intentional CTA clicks remain separate intent events. These events are never labeled trial starts, real-job activation or paid conversions. Showcase activity stays outside activation metrics.

Audit findings: Stripe webhook subscription synchronization and `invoice.paid` processing are authoritative operational lifecycle sources. `recordAttribution` deduplicates subscription/invoice identifiers but only writes affiliate attribution for referred owners; it is not a general acquisition funnel. A subscription creation record can be trialing and a paid invoice can have zero amount. Public pageviews and intent events do not currently have a verified privacy-safe join to actual trial creation, first non-demo job, positive subscription revenue or test-account exclusions. Do not calculate revenue per visitor or trial-to-paid conversion from clicks or affiliate records alone.

Focused follow-up: design a consent/privacy-compatible acquisition-to-company join, define actual trial entry and positive paid invoice semantics, define first real job with demo/fixture/test exclusions, and deduplicate lifecycle events from their authoritative persisted records. Review retention and test-account handling before instrumenting those sources. No auth, billing webhook, job creation, customer record or analytics warehouse changes are part of this refinement. Live analytics ingestion and custom-event account limits require operator verification.

### Discovery and localization

The same React tree supplies static and client content. The prerender i18next instance now loads the existing English `common` resource so new content is actual copy, not translation keys. Calculator defaults, assumptions, normal prices, capacity distinctions, shared features and FAQ answers are meaningful without JavaScript. Existing 24 routes, metadata/canonicals, sitemap, robots, production indexability/preview noindex, structured data, app-shell handoff, microsites and service worker architecture are unchanged.

All new hero/credibility/pain-point/role/calculator/pricing/feature-parity/FAQ/CTA copy is in English and natural Spanish `common.json` resources. Spanish registry labels retain the registry's capability IDs and destinations. The existing language switcher persists explicit choice with the established helper. Existing editorial sections, Journey, navigation and illustrative product text remain English as before; this sprint does not claim full translation of the legacy homepage. A stale FAQ statement that the entire homepage is English was removed.

### Boundaries and review limitations

Billing, entitlements, cleaner enforcement, Stripe IDs, pricing amounts, trial duration, promotions, checkout, auth, routing, dedicated platform/solution pages, Showcase implementation and Journey behavior are unchanged. No new service, deployment, storage or paid analytics tool was provisioned. Social proof remains deferred. Production was not modified.

Validation results and representative captures are recorded below after execution. Local browser checks do not replace live authenticated role/tenant, actual checkout/cancellation, production analytics ingestion or production HTTP checks. Those flows are intentionally not exercised against customer records.

### Executed validation and evidence

- Frontend and Convex typechecks passed. The final frontend typecheck was repeated after updating the Showcase test.
- Production-mode frontend-only build passed; all 24 public HTML documents generated with the expected local/preview noindex policy. Existing large-chunk warning remains. Production indexing logic was not changed or deployed.
- Final focused regression command: `npm exec vitest -- run packages/frontend/src/demo/ShowcasePublicLaunch.test.ts packages/frontend/src/pages/auth packages/frontend/src/marketing packages/frontend/src/StaffAuthApp.test.ts --maxWorkers=2`: **9 suites, 58 tests passed**. Covers calculator formulas/defaults/zero/negative values/break-even/all plans, canonical prices/caps, parity copy, CTA paths, translated rendering, hydration, deduplicated events, Journey navigation and auth/public discovery boundaries.
- Full repository suite: **2,521 passed, 7 failed, 1 skipped** before updating the one expected hero-copy assertion. That updated Showcase suite then passed in the final focused run. The other **6 failures were reproduced on untouched `origin/main` at `feebd24`** in an isolated checkout (39 tests: 33 passed, 6 failed). No unrelated fixes were mixed into this sprint.
- Existing baseline failures: `vercelRoutes.test.ts` has three old app-shell/index expectations; `vercelRuntimeGraph.test.ts` rejects sitemap imports outside the frontend directory; `DemoMode.test.ts` and `ClientShowcase.test.ts` each expect the former inline service-worker guard. The current discovery and handoff tests pass. Full CI therefore must not be described as green until those baseline tests are reconciled in follow-up.
- Local production browser inspection at 1440×1000, 768×1024, 390×844 and 320×800 found no page-level horizontal overflow. Checked desktop/mobile hero, pain/role content, calculator layout, negative estimates, keyboard range controls, plan selection, standard vs holiday prices, Journey Grow/restart, native feature-parity FAQ, language switching, Showcase entrance, and calculator Pro signup selection. No unexpected console errors or warnings observed. Assessment entry is covered in the rollout-enabled regression test; local browser build retains the existing disabled flag.
- Git whitespace validation passed. No billing, entitlement, auth, route config, dedicated solution/platform page or service-worker source changed.
- Captures: `artifacts/homepage-conversion-v1/desktop-hero.jpg`, `desktop-calculator.jpg`, `desktop-pricing.jpg`, `desktop-pricing-cards.jpg`, `mobile-hero.jpg`, `mobile-calculator.jpg`, `mobile-calculator-results.jpg`, `mobile-pricing.jpg`, `mobile-pricing-cards.jpg`.
- Files: homepage `LandingPage.tsx`, `HomepagePricing.tsx`, `homepageContent.ts`, `homepage.css`; new `HomepageConversion.tsx`, `TimeValueCalculator.tsx`, `timeValue.ts`; calculator/homepage/Showcase/prerender regression tests; `build/renderPublicPages.tsx`; English/Spanish `common.json`; this document and the existing brand guide; representative screenshots.

Additional pre-existing presentation issue observed during browser validation: `GetStartedPage.tsx` (outside homepage scope) still lists different features for each tier. Its signup flow remains unchanged and correctly receives the calculator's selected plan. The final pricing cleanup below resolves that presentation issue; it was not a change to backend entitlements. Live customer checkout, billing/cancellation, backend analytics ingestion, authenticated tenant sessions and production HTTP were not exercised. No Search Console submission, production deployment or production data mutation was performed.

Verdict: **IMPLEMENTATION COMPLETE — VALIDATION LIMITATIONS**. Focused checks pass; six baseline full-suite failures and the live verification limits above remain explicitly documented.

### Final pricing consistency cleanup (PR #337)

The signup inconsistency noted above is resolved. `GetStartedPage` now repeats the approved “One platform. Every feature. Your team size.” message, shows canonical price and active-cleaner capacity on each selectable plan, and explicitly states **All features included** for Solo, Team and Pro. The selected summary describes intended business size; one concise shared list covers operations, quality/red flags/reworks, both portals and financials/analytics. It does not duplicate the homepage's full pricing section.

The adjacent inactive-subscription selection in `SubscribePage` reuses the same presentation, replacing its duplicate price/capacity literals and making parity explicit. Its existing active-subscription / Manage Billing branch is unchanged. A narrow review of `BillingSection` found plan/status/price presentation without contradictory feature-access claims; no larger billing copy change was needed. No actual entitlement discrepancy was identified in this presentation-focused review.

The reusable `SubscriptionPlanPresentation.tsx` reads `planPrice`, `planDisplayName`, `cleanerLimit` and `ScrubPlan` directly from the existing canonical plan module. No new independent price or cleaner-limit configuration exists. Signup keeps the original URL parser, Team fallback, email state, checkout-attempt idempotency, action payload and redirect behavior. Homepage/calculator plan query parameters are unchanged. Stripe products/IDs, prices, 14-day trial and eligibility, entitlements, limits/enforcement, promotions/coupons, webhooks, authentication and subscription management remain unchanged. The public checkout still accepts promotion codes through its existing backend behavior; no coupon flow or promotional calculation was added to signup.

All new signup presentation uses the established English/Spanish resources and language switcher. The email label now has its matching input ID. Native plan buttons expose selected state and retain keyboard activation/focus styles. Browser review covered 1440, 768, 390 and 320 px widths, including Spanish at the narrow width, without horizontal overflow or unexpected console errors. No real checkout, payment, trial creation or customer-data mutation was performed.

Validation: frontend typecheck, production frontend build (24 public HTML pages), git whitespace validation, and focused tests for all three plan choices, identical included content, canonical price/capacity, homepage parity, calculator-to-signup preservation, English/Spanish copy and mocked unchanged checkout payloads passed. Existing holiday campaign tests continue covering promotional presentation and expiry. The active billing branch is covered without changing subscription management. The complete focused regression set passed: **10 suites, 66 tests**.

Reviewed GitHub CI run [941](https://github.com/BetterU-World/Scrubadub-App/actions/runs/46759865534): both typechecks passed; tests reported **2,522 passed, 6 failed, 1 skipped**; the build step was skipped after test failure. All six failing assertions match the previously confirmed `feebd24` baseline: three `vercelRoutes`, one `vercelRuntimeGraph`, one `ClientShowcase`, one `DemoMode`. No additional PR regression appeared. Required checks and branch protection are not bypassed, and this task does not repair those unrelated tests. The final pushed commit's CI result must be read separately from this historical run.

Four added signup captures (the nine original homepage images are preserved):

- [Desktop, English](https://github.com/BetterU-World/Scrubadub-App/blob/codex/homepage-conversion-v1/artifacts/homepage-conversion-v1/signup-desktop-en.jpg)
- [Mobile, English](https://github.com/BetterU-World/Scrubadub-App/blob/codex/homepage-conversion-v1/artifacts/homepage-conversion-v1/signup-mobile-en.jpg)
- [Desktop, Spanish](https://github.com/BetterU-World/Scrubadub-App/blob/codex/homepage-conversion-v1/artifacts/homepage-conversion-v1/signup-desktop-es.jpg)
- [Mobile, Spanish](https://github.com/BetterU-World/Scrubadub-App/blob/codex/homepage-conversion-v1/artifacts/homepage-conversion-v1/signup-mobile-es.jpg)

The existing Git-connected frontend preview branch alias is [available here](https://scrubadub-app-frontend-git-codex-hom-92a243-scrubadubs-projects.vercel.app/get-started?plan=team). It tracks successful branch preview builds; immutable deployment records identify the exact commit. Vercel project metadata confirms SSO protection is enabled for all deployments except custom domains, so this preview requires an authorized Vercel account. Backend behavior depends on the existing preview environment. No settings, environment variables or infrastructure were changed to make a preview. Local production screenshots are the verified visual evidence; live checkout/production behavior remains untested.

The approved homepage direction is unchanged. No new infrastructure was provisioned. Production is not merged, promoted or deployed by this cleanup. Social proof remains deferred. **READY FOR FOUNDER REVIEW**, with required CI baseline failures explicitly retained for release review.

## Business Time Recovery Calculator V2 — current calculator contract

This replaces V1's financial time-value model in the existing homepage position and keeps the `#time-value` anchor for compatibility. The historical V1 formulas above are superseded. V2 does not estimate monetary savings, additional income, profit, financial ROI or subscription break-even. The hourly monetary-value input and all financial savings/net-value outputs, old implementation module, obsolete translations and obsolete tests are removed.

The section leads with **THE BUSINESS BEHIND EVERY CLEAN**, **What would you do with more time?**, and “See how reducing your administrative workload could give you more time to grow your business — or simply enjoy your life.” Five independent native sliders use 0–15 hours/week in 0.5-hour steps. Illustrative defaults are scheduling 3, communication 2, quality follow-up 2, invoicing 1 and information organization 2, totaling 10 hours/week. Quality follow-up explicitly means administrative review and coordination, excluding physical cleaning and on-site inspections. These defaults are not measured averages.

Three user-selected hypothetical reduction scenarios are 10%, 25% (default) and 50%; none is an expected SCRUB result. The pure `timeRecovery.ts` model uses unrounded intermediates:

- Weekly administrative workload = sum of the five inputs.
- Weekly hours recovered = workload × selected percentage / 100.
- Annual hours recovered = weekly recovered × 52.
- Monthly hours recovered = annual recovered / 12.
- Equivalent eight-hour days reclaimed = annual recovered / 8.
- Subscription cost per potential recovered hour = standard monthly subscription price / monthly recovered hours; null when recovered hours are zero.

Display precision is up to one decimal for hours/days and two currency decimals for subscription cost. Zero workload shows zero time and an accessible unavailable em dash for cost, never infinity, NaN or a misleading zero-dollar price. Defaults display **2.5 hours/week, 10.8 hours/month, 130 hours/year and 16.3 equivalent eight-hour days/year**. The equivalent days are blocks of time, not promised vacation or days off.

A shared frontend helper reads canonical `convex/lib/plans.ts` names, prices and cleaner limits. Every plan includes every feature; only cleaner capacity changes. Selecting Solo, Team or Pro changes subscription cost and signup destination, never recovered time. Default-scenario subscription costs are approximately $3.23, $6.00 and $13.85 per potential hour, respectively. Standard recurring prices are used; temporary promotions remain in their established pricing/checkout presentation and are never projected into this model. CTA routes remain `/get-started?plan=solo|team|pro`.

The visible disclaimer is: “Illustrative scenario based on your inputs and assumed workload reduction. Not a measured SCRUB performance claim or guaranteed financial return.” It appears as readable text beside the results/cost comparison. The primary labels and scenario controls independently communicate uncertainty. All new content, plural forms, controls and unavailable states are localized in English and Spanish. Native sliders expose labels and localized value text; focus is visible; results update immediately. A polite status announces committed changes or changed scenarios/plans, rather than announcing every slider movement or initial hydration.

Analytics continuity: `homepage_calculator_engaged`, `homepage_calculator_plan_selected` and `homepage_calculator_trial_clicked` retain their intent definitions. New emissions include `calculator_version: time_recovery_v2`; historical unversioned calculator events describe V1. The new `homepage_calculator_scenario_selected` contains only the bounded selected reduction percentage and version. First changed workload/scenario/plan engages once per mount. Repeat selection of the active scenario/plan does not emit duplicate selection events. No workload values, aggregate hours, costs, hourly monetary values, personal identifiers or inferred actual business performance are sent. Render/hydration produce no intent events; CTA clicks remain intent rather than actual trial/customer conversions.

The hero, page order, Journey, founder/product/solution content, signup/billing/authentication and discovery architecture are unchanged. The unrelated typography observation remains pending the founder's screenshot; no section was guessed or broadly restyled. Local and remote validation plus screenshot/preview links are recorded in the V2 draft PR. No new infrastructure or production deployment is authorized for V2.

Executed V2 validation: the focused calculator/homepage/signup/public-discovery/promotion set passed **50 tests across 8 suites**; the full repository suite passed **2,550 tests with one existing intentional skip and zero failures**. Both typechecks and the production frontend build passed; all 24 public HTML documents generated. The final promotion rendering regression checks ensure no translation keys leak into English or Spanish pricing. Unrelated translation namespaces were compared with the released baseline and preserved exactly. Whitespace validation passed.

Browser review covered 1440, 768, 390 and 320 px widths; all five sliders were adjusted independently with the keyboard, all reduction scenarios and plans were selected, zero hours showed an unavailable cost, and Pro carried into signup. English/Spanish rendering and refresh were checked, including narrow Spanish plan-price/capacity readability. No unexpected console errors, page overflow or clipped calculator controls were observed. Five representative screenshots and a bounded local browser evidence record are under `artifacts/time-recovery-v2/`. No real checkout or customer record was created. Remote CI and the existing Git-linked preview are recorded in the draft PR after their terminal results; V2 is not authorized for production.


### Selector clarity refinement (PR #338)

The selector asks “What if you could spend less time on administrative work?” Each percentage includes “Less admin time.” A live before/after sentence uses the pure model’s `remainingWeeklyHours = weeklyAdministrativeHours - weeklyHoursRecovered`, without rounding intermediates; only this comparison displays up to two decimal places. At 13.5 weekly hours, remaining workload is 12.15 (10%), 10.125 (25%, displayed 10.13) or 6.75 (50%). Existing recovered-time and subscription outputs retain their original precision and behavior.

A compact neutral/green segmented bar represents remaining versus potentially recovered time, with a visible legend and one accessible text equivalent. At zero workload both segments have zero width and an explicit neutral empty state. English and Spanish cover all new copy and singular/plural quantities. The bar and explanatory sentence are not additional live regions; existing committed-result announcements and all analytics events/payloads are unchanged. No claims, dependencies, infrastructure or unrelated typography changes are introduced. Updated visual evidence lives in `artifacts/time-recovery-v2/clarity/`; final release evidence is recorded in PR #338.


## More time for what matters — calculator messaging refinement

The calculator now opens with “MORE TIME FOR WHAT MATTERS” and “You built a business to create a better life. Not to spend your life managing a business.” Before the workload inputs, “Start with structure. Grow with confidence.” explicitly welcomes solo cleaners, early-stage businesses and growing companies: no large team or minimum administrative workload is needed. Systems established today can support future growth; professional presentation, organization and consistent operations are valuable independently of time recovery. The approved introduction explains that this calculator explores only one part of SCRUB’s value. Every plan retains every feature; cleaner capacity alone distinguishes tiers.

Monthly potential time reclaimed remains the primary result. Family/friends, business growth and personal time appear as equally valid choices for hypothetical reclaimed time, never guaranteed SCRUB outcomes or a recommended way to spend it. The annual eight-hour equivalence and visible disclaimer remain; the closing message says a business should support the life its owner wants. All copy has natural EN/ES localization. Compact text treatments use the existing section and results surface, with a calculator-scoped headline size for the longer copy. No model, defaults, scenarios, plan/pricing, signup, analytics, surrounding-section or infrastructure changes. Zero workload retains the full value-beyond-time message and trial pathway without inflated estimates or eligibility thresholds. Release evidence is recorded in the focused PR and its artifacts to avoid a documentation-only deployment.
