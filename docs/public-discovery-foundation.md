# Public content and architecture foundation

Repository evidence is based on the local `origin/main` snapshot at `8939551`. This inventory describes routing and feature evidence in source. Live deployment, tenant records, Search Console, and backlink data require separate verification.

## Historical SEO route inventory

All eight routes below remain explicit in `packages/frontend/src/App.tsx` and listed by `packages/frontend/api/sitemap.ts`. Their source components are in `packages/frontend/src/pages/seo/`. On a normal signed-out visit the Vercel single-segment rewrite reaches `api/mini-site.ts`, returns the reserved slug's generic app shell with HTTP 200, and React renders the route. Each sets its title after mounting. The initial HTML uses shared metadata and the homepage canonical from `index.html`. Authenticated routing takes a different branch and should be checked before changing legacy URLs. Every slug below is reserved in both `convex/lib/slugs.ts` and `api/_miniSiteRuntime.ts`, and is bypassed by the app's tenant dispatch.

| URL | Introduction and source component | Current content purpose | Proposed treatment after successor is published |
| --- | --- | --- | --- |
| `/cleaning-business-software` | `bd11158`, CleaningBusinessSoftwarePage | Broad cleaning business software overview | Update in place during transition. Evaluate a redirect to the Platform overview once the successor covers the same intent. |
| `/airbnb-cleaning-software` | `bd11158`, AirbnbCleaningSoftwarePage | Short-term rental turnovers and scheduling | Retain and correct calendar claims pending a complete short-term rental Solution. Evaluate a redirect to that page. |
| `/cleaning-company-management-software` | `bd11158`, CleaningCompanyManagementSoftwarePage | Team and cleaning company operations | Consolidate with the broad Platform overview if it preserves team-management intent. |
| `/cleaning-checklist-app` | `78e510d`, CleaningChecklistAppPage | Job checklists and cleaning standards | Retain until a Quality Management successor covers checklist-specific queries and workflows. |
| `/janitorial-software` | `78e510d`, JanitorialSoftwarePage | Janitorial operations and recurring work | Consolidate with Commercial Cleaning after checking janitorial-specific intent and coverage. |
| `/maid-service-software` | `78e510d`, MaidServiceSoftwarePage | Maid service scheduling and team workflows | Consolidate with Residential Cleaning after checking distinct intent. |
| `/commercial-cleaning-software` | `78e510d`, CommercialCleaningSoftwarePage | Commercial cleaning business workflows | Update during transition. Evaluate a redirect to the Commercial Cleaning solution once live. |
| `/house-cleaning-business-software` | `78e510d`, HouseCleaningBusinessSoftwarePage | Residential cleaning business operations | Evaluate a redirect to the Residential Cleaning solution once live. |

History of the SEO component directory, route declarations, and sitemap shows two additions of three and five pages. `f23c1dd` added the original sitemap with the homepage and the `/login` and `/signup` account entry points. The account routes still exist and should retain their authentication purpose. `cb13f55` replaced the static sitemap with the dynamic endpoint and routed microsites through request-time rendering. No removal of these eight pages was found in this history. `robots.txt` allows crawling and advertises the sitemap. The sitemap also includes eligible company microsites. Public request and legacy portal token paths have Vercel noindex headers, and the microsite handler applies its own noindex rules.

Keep all eight slugs reserved throughout any migration. Before applying any redirects, verify live HTTP, rendered content, canonical and indexability, signed-in and signed-out behavior, traffic and query intent, and any available Search Console or backlink evidence. Use one direct permanent redirect only once the destination delivers the same substantive answer. Update internal links and sitemap together, check for redirect loops, and preserve the applicable tenant and token routes. A technical rewrite can preserve a 200 page while content coverage is reviewed.

## Public navigation and route precedence

| Surface | Route or convention | Publication rule |
| --- | --- | --- |
| Homepage | `/` | Existing entry. Introduce the connected journey and FAQ in Package 2. |
| Platform overview and capability pages | Candidate `/platform` and `/platform/<capability>` | Publish the overview and verified capability destinations in later packages. |
| Industry solutions | Candidate `/solutions` and `/solutions/<industry>` | Residential, short-term rental, and commercial cleaning. |
| Product Showcase | `/showcase` | Existing public entry. Deep links under `/internal/demo/<persona>` require `VITE_ENABLE_DEMO_MODE`. |
| Operations Assessment | `/assessment` | Existing app entry. Respect rollout via `assessmentFeature.ts` before linking. |
| Brand philosophy and education | Homepage philosophy section first | Choose educational routes when substantive content exists and slugs have been checked. Existing in-app guidance remains separate. |
| Pricing, contact and legal | `/#pricing`, `/contact`, `/terms`, `/privacy` | Keep the existing permanent `/pricing` redirect and checkout flow. |

Vercel's giveaway and sitemap rules precede the tenant rewrites. Single segments and `/<slug>/cleaner` pass through the mini-site function; other paths fall through to the SPA. `App.tsx` separately dispatches assessment, request/client/proposal token links, authenticated client routes, and company microsites ahead of the main authenticated/anonymous split. The request-time tenant handler keeps publication checks, legacy eligibility, QA/preview noindex rules, invalid/missing-site 404s, and cleaner-page noindex. Its reservation list must agree with the Convex slug validator and client dispatch.

`platform` and `solutions` are valid tenant slugs today. Check all production company-site records, including drafts and legacy records, with an authorized operator before claiming either root. Coordinate reservation/provisioning and deployment to close the race between checking and claiming. If either overlaps with a tenant, keep its root and cleaner URLs intact and choose an audited alternative or an explicit deeper prefix such as `/marketing/platform/<capability>`. Use exact generated marketing paths ahead of tenant rewrites. Avoid broad prefix catches and the reserved cleaner suffix. Treat active `/pricing` precedence as a separate legacy audit because its redirect already owns that URL at Vercel and its slug is absent from the inspected reservation sets.

Reuse the current design tokens, buttons, focus styles, and responsive layout patterns. Extract the homepage's existing landing sections or product illustrations when a real second caller needs them. Share public navigation/footer, metadata, and sections that genuinely repeat, while allowing industry pages to lead with their cleaning workflow. Candidate destinations are editorial inputs only. Link and sitemap lists should enumerate shipped pages.

## Product fact coverage

The typed registry covers ten capability groups, six brand pillars, and three industry audiences. Each record carries product source paths, qualified functions, related groups, and a proposed destination. Public callers receive an allowlisted projection with availability and limitations and without source evidence. Showcase paths are resolved separately against the demo rollout flag. The owner, worker, and client sample workspaces use fictional fixtures. Use only destinations marked implemented in `demo/showcaseRegistry.ts` and confirm their behavior with the build flag enabled before publishing direct links.

Current source supports iCal feed import and review, with owner-confirmed guest classification and enabled job creation automation. There is no evidence here for direct PMS APIs, hands-off assignment, or automatic inventory replenishment. Company sites use product-provided templates and publishing eligibility. Proposal decisions and agreement drafting, delivery and signing are distinct. Client views depend on the relationship and shared or issued records. Manager access is responsibility- and assignment-scoped, and finance stays subject to role and payment-account controls. Customer invoicing and worker compensation are separate workflows. Outside worker payment recording is a ledger declaration. Verify actual production plan entitlements, payment readiness, and rollout switches before broad plan or country claims. English and Spanish resources exist in `src/i18n`. Translation coverage varies by surface, and the public marketing copy includes English-only content.

## Initial HTML recommendation

Use a small build-time React prerender entry for an explicit allowlist of public marketing routes. Start with stable English page content, semantic journey stages, native FAQ disclosures, ordinary anchor links, per-page title/description/canonical, and links to active destinations. Emit Vite assets and page HTML from the same release and hydrate the same component tree with identical initial inputs. Give the public entry an independent browser bootstrap. The current `main.tsx` mounts the authenticated application with Convex and session recovery except for Showcase/demo. Reuse its product entry for authenticated routes and company microsites.

The isolated test harness renders a representative React page and metadata to a complete initial document, parses it without running JavaScript, then hydrates the exact tree and exercises an FAQ control. It uses the registry and existing destinations. No route, Vite output, or browser entry imports the proof. It checks markup and hydration feasibility in jsdom. Vite integration, raw Vercel responses, CSP enforcement, and full browser verification remain follow-up gates.

The existing giveaway HTML emitter in `vite.config.ts` demonstrates a post-build HTML asset and explicit Vercel rewrite. Verify asset base paths, public-page caching, canonical host, preview noindex, and rewrite precedence when implementing the marketing entry. Keep CSP-compatible external module scripts and avoid inline executable bootstrap. Test service-worker navigation and stale-cache behavior. Track existing Vercel Analytics coverage (`App.tsx`, with a separate Showcase bootstrap) and assessment telemetry independently from product reporting. Verify page-view behavior on the new entry and avoid token URLs or private data in instrumentation.

The main risk is divergent first render. Browser APIs such as storage, navigator and clipboard belong in effects or event handlers. The current language bootstrap reads browser preference and storage at import time. Initialize SSR and first hydration with the same locale, then resolve saved preferences; localized URLs and hreflang require dedicated coverage and a review of translated copy. Give Convex-backed widgets an identical initial state or mount them after hydration. Keep subscription checks and checkout on the existing authority. The current landing contains plan/trial copy and presentation logic driven by a timed holiday campaign, localized amounts, campaign terms, and an assessment feature flag. Separate these from the stable page body. Render a deterministic state on both sides and resolve time-sensitive content after hydration, or use request-time rendering for public content that must be accurate in its first response. For the latter, use an explicit marketing-only Vercel handler with the same public React template, inputs and CSP, with cache lifetime bounded by offer changes. Avoid crawler-specific HTML in either design.

The homepage has an extra decision because `/` currently doubles as the signed-in dashboard entry. Preserve that behavior with the existing authoritative session branch and verify signed-in first load, sign-out, refresh, and fragment pricing. A browser token is not equivalent to an independently verified server session. Prototype the handoff before changing the homepage entry. Keep microsites on their current request-time path.

## Package 2 prerequisites

- Confirm which destinations and calls to action can go live in the homepage package and align them with the verified feature qualifications.
- Agree on the homepage auth handoff, first-render locale, and live pricing/promotion treatment before enabling HTML generation for `/`.
- Audit candidate namespace and redirect ownership before introducing collision-prone navigation or sitemap entries.
- Validate real browser hydration and raw preview HTML, including auth, tenant, legal, token, assessment, and Showcase entry regression cases, before production promotion.
