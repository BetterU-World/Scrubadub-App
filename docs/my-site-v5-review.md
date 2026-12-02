# My Site V5 review and release notes

## What changed

The existing registry contains A–H. A (Classic), B (Dark), C (Signature) and D (Impact) retain their IDs, defaults and presentation rules. E–H start light; explicit owner-selected theme and accent values take precedence. Clearing appearance uses the template's default. Only Serenity shares Signature's warm neutral surfaces; owner accent colors still use the existing accessible color derivation.

| Template | Hero and navigation | Services, team and photography | Resources, conversion and footer |
| --- | --- | --- | --- |
| E — Serenity | Floating rounded navigation; asymmetrical text/arched photograph; relaxed serif hierarchy | Spacious single-column rounded services; warm personal portraits; staggered rounded gallery | Rounded information cards; inset pill-shaped conversion panel; warm footer |
| F — Executive | Top rule; structured masthead with headline and inquiry content in separate desktop columns; wide photograph underneath | Numbered capability matrix; rectangular leadership profiles; organized project frames | Single-column resource desk; left-aligned inquiry panel; structured contact footer |
| G — Vibrant | Bold hierarchy; interlocking tinted copy and offset photograph blocks | Alternating-width service modules; personality-forward large portraits; offset gallery tiles | Geometric resource cards; asymmetric closing panel; tinted footer |
| H — Essential | Static, minimal navigation; photograph comes first; restrained copy beneath | Text-forward service list with a desktop side heading; unboxed profiles; wide two-column photography gallery | Simple ruled resource listings; quiet neutral conversion panel; compact footer treatment |

On narrow mobile screens split compositions stack, offset gallery/service positioning is removed, hero images use deliberate mobile aspect ratios, and all shared contact/quote actions remain available. No new animation is introduced. All new templates collapse the unused hero visual when no photograph exists, rather than reserving an empty photo column. Existing gallery/portrait contain behavior is preserved; the hero retains its established cover crop.

## Shared architecture and boundaries

- `convex/lib/miniSiteTemplates.ts`: four additional entries. Template ID/layout types and the union in `miniSiteTemplateValidator.ts` derive from this registry. The schema, mutation args and public query return validators automatically widen together.
- `packages/frontend/api/_miniSiteAppearance.ts`: accepts the shared layout type; retains accent normalization/contrast and existing defaults. No second template registry.
- `packages/frontend/src/index.css`: extends shared designed-template rules and adds distinct E–H compositions and selector thumbnails. A–D rules remain scoped to their existing layouts.
- Both `src/i18n/en/common.json` and `src/i18n/es/common.json`: template names and descriptions. The existing selector enumerates all eight registry entries automatically.
- Focused tests in `miniSiteSections.test.ts`, `miniSiteAppearance.test.ts`, `SiteSetupServiceDetails.test.ts` and `MiniSiteContent.test.ts`: all IDs, persistence and shared content, draft preview isolation, rendering, sparse content, appearance, media and approved resources.
- `packages/frontend/vercel.json`: automatic deployment disabled only for `codex/my-site-v5-templates`.
- `scripts/verifyMySiteV5.mjs`, `scripts/fixtures/my-site-v5/` and `docs/my-site-v5-screenshots/`: reproducible isolated visual review fixtures, captures and machine-readable results. Photography sources are listed with the fixtures.

The existing `MiniSiteContent` renderer dispatches by the registry's layout. Shared section ordering, visibility and presentation, media components, PDF links and operational destinations remain canonical. No template-specific business logic is added. No generated Convex files are edited. The HTTP fallback continues to use its existing escaped shared HTML; the selected designed presentation is applied by React, as with C/D.

Unsaved owner changes live only in editor state and preview. Saving uses the existing upsert/publication semantics; this change does not introduce an independent persisted draft snapshot for an already-published site. Previously saved A–D sites do not change templates automatically.

## Validation

- Focused Vitest suite: **100 tests passed across 7 files**. Includes backend public document authorization/revocation boundaries, media preservation while switching A–H, owner selection/preview/save behavior, both locales, all-template rendering, missing content, and appearance contrast for preset/extreme accent colors.
- Frontend TypeScript: passed.
- Convex TypeScript: passed.
- Production frontend build: passed; the existing large-bundle warning remains.
- `git diff --check`: passed.
- Isolated Chromium matrix: **64 cases**, E–H × light/dark × 320/390/768/1440 px × populated/sparse. Checks horizontal overflow (including child bounds), loaded images, one h1, runtime errors, gallery open/Escape dismissal, and closing CTA text contrast. Desktop/mobile screenshots were visually inspected. Long names and no hero/media/services are exercised in sparse cases.

These are local fixture browser tests plus real backend tests with `convex-test`; they do not represent a hosted authenticated end-to-end run. No Convex deployment was performed. Safari/iOS, assistive-technology testing, and hosted quote/application submission remain release smoke-test work. The screenshot harness scrolls through images before capturing full pages. The existing sticky mobile action bar appears at the first viewport boundary in full-page images; during normal use it follows the viewport and keyboard-focus handling remains shared.

## Founder screenshots

All captures use identical fictional content, owner accent and photographs. The before/after entry demonstrates paired-image layout only and makes no cleaning-result claim.

| Template | Desktop light | Desktop dark | Mobile light | Mobile dark |
| --- | --- | --- | --- | --- |
| Serenity | [View](my-site-v5-screenshots/E-1440-light.webp) | [View](my-site-v5-screenshots/E-1440-dark.webp) | [View](my-site-v5-screenshots/E-390-light.webp) | [View](my-site-v5-screenshots/E-390-dark.webp) |
| Executive | [View](my-site-v5-screenshots/F-1440-light.webp) | [View](my-site-v5-screenshots/F-1440-dark.webp) | [View](my-site-v5-screenshots/F-390-light.webp) | [View](my-site-v5-screenshots/F-390-dark.webp) |
| Vibrant | [View](my-site-v5-screenshots/G-1440-light.webp) | [View](my-site-v5-screenshots/G-1440-dark.webp) | [View](my-site-v5-screenshots/G-390-light.webp) | [View](my-site-v5-screenshots/G-390-dark.webp) |
| Essential | [View](my-site-v5-screenshots/H-1440-light.webp) | [View](my-site-v5-screenshots/H-1440-dark.webp) | [View](my-site-v5-screenshots/H-390-light.webp) | [View](my-site-v5-screenshots/H-390-dark.webp) |

[Browser results](my-site-v5-screenshots/results.json)

## Deployment order and rollback

1. After founder approval, deploy the widened Convex registry/validators **before** the frontend can save E–H. Existing A–D rows remain valid without migration.
2. Release the compatible frontend, including the public renderer and owner selector. Verify the hosted fallback accepts the new IDs and hydration applies their layouts.
3. Once E–H are persisted, keep A–H validators on rollback. Narrowing them can reject stored rows and block deployment. A frontend rollback must retain recognition and a compatible rendering path for E–H; preferably roll back unrelated changes while retaining this registry/CSS support. The current unknown-ID fallback to Classic is defensive, not a replacement for a tested compatible rollback release. Never rewrite owner selections automatically to permit rollback.

No production deployment or merge is authorized by this PR. Automatic deployments are disabled on the draft branch.

## Recommended hosted smoke test

1. Use a designated QA company. Confirm all eight choices and matching preview compositions in English/Spanish. Switch A→E→F→G→H→B→C→D, checking content, image references, visibility/order and explicit appearance settings remain intact.
2. Keep the public page open while making unsaved changes. Confirm it stays unchanged until the existing save/publish action. Reload the editor after saving each new ID. Confirm publish/unpublish and a missing slug behave as before.
3. From every new public template, request a service quote and an add-on, open hiring/application and any configured portal entry points, call/email, open the gallery with keyboard and touch, and download an approved PDF. Confirm revoked/unapproved/cross-company documents remain unavailable.
4. Check an existing A/B/C/D published site. Verify hero/logo cropping, team fallbacks, empty sections, no-photo Essential, long business names, both themes and very light/dark accent selections at 320 px, tablet and desktop widths.
5. Check keyboard focus, disclosures, gallery focus restoration and the sticky action bar on a real mobile device. Review Safari and screen-reader navigation before production approval.
