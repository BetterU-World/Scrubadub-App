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
