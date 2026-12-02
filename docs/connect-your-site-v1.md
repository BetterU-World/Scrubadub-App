# Connect Your Site V1

## Behavior and compatibility

Reuses /r/:token, /:slug/cleaner, clientRequests, cleanerLeads and existing owner notifications. No new external integration or production migration.

Application availability is applicationsEnabled ?? isMiniSitePublished(site), plus valid slug and existing company. The optional boolean lives on companySites. Legacy published/configured sites remain available; unpublished/untouched records default off. Every upsertSite freezes the previous effective availability before updating marketing fields. New site records start disabled. Explicit enable/disable always wins, including later publication transitions. Unpublishing cannot change the frozen setting. No bulk migration is needed.

The narrow getApplicationBySlug query exposes only company identity, website publication status and already-published appearance. Unpublished identity uses companies.name. Marketing getBySlug and publication-gated resources are unchanged. HTTP hiring resolution uses the same operational query; invalid/disabled/missing companies return 404 and noindex, infrastructure errors 503. Request routes retain existing noindex headers. Sitemap remains published marketing sites only.

getIntakeLinks retrieves company-owned tokens without requiring companySites. ensurePublicRequestToken remains owner-authenticated, idempotent and site-independent. The owner can explicitly generate a missing request token; published marketing sites retain automatic token setup. setApplicationsEnabled repairs a missing slug reservation using existing provisioning logic and never publishes marketing content. The builder remains available below Connect Your Site.

Customer-facing Copy/Open/QR/caption URLs use https://scrubscrubscrub.com. Builder preview and relative local website inspection remain environment-specific. Clipboard success follows the awaited write. Application enable/disable and request generation have loading/error/retry states, and link-query errors have a local retry boundary.

## Security and residual limitations

Public submissions resolve tenants server-side. Add-on company/public/status/version/quantity validation and existing rate limits are preserved. Public strings now have bounded lengths; names and email addresses receive server validation without requiring previously optional fields. Requests retain canonical source public_link, leadType booking_request, status new and active-owner notifications. Applications retain status new; no application notifications or worker accounts are added.

Effective active applications lock slug editing in both backend and UI. After disabling, changing a slug still breaks historical links; a released slug may later belong to another company. This restriction does not solve historical URL reassignment. Request tokens remain stable; no revocation interface is added.

Subscription cancellation, suspension and billing eligibility semantics are unchanged. Public intake currently bypasses authenticated subscription guards. Recommend a separate lifecycle review to define consistent public read/write eligibility and administrative shutdown. Existing request limits are three submissions per ten minutes per token and per email; application limits are per email. These are not comprehensive bot protection, and the shared request-token quota can affect legitimate visitors. No CAPTCHA, IP infrastructure, or submission deduplication was added.

Privacy copy explains delivery to the cleaning business through SCRUB and links the existing SCRUB privacy policy. It adds no marketing consent or promise about the business's independent practices.

## Validation

- 134 tests across 11 focused backend/frontend suites passed, including availability defaults, publication transitions, missing records, stable tokens, tenant boundaries, existing add-on validation, input bounds, canonical records/notifications, HTTP status/noindex, Vercel runtime packaging, all eight templates, localization, clipboard and owner setup states.
- Frontend and backend typechecks passed.
- Production frontend build passed; existing large-bundle warning remains.
- Browser inspection: local rendered fixtures with production CSS, desktop 1280px and mobile 390px; English owner/request and Spanish owner/application layouts. These screenshots are presentation checks, not deployed end-to-end tests. Backend paths were exercised in convex-test only. No deployment or production data was used.
- Screenshot files: artifacts/connect-site-v1/owner-desktop-en.png, owner-mobile-es.png, application-mobile-es.png, request-mobile-en.png.
- Generated Convex files were not manually edited. No backend push was performed because deployment is explicitly deferred.

## Files

Backend: schema.ts; authInternal.ts (shared slug helper extraction); mutations/companySites.ts, cleanerLeads.ts, clientRequests.ts; queries/companySites.ts; lib/applicationAvailability.ts, provisionSiteSlug.ts, publicIntakeValidation.ts; lib/__tests__/connectSite.test.ts.

Frontend: api/mini-site.ts and _miniSiteRuntime.ts; src/App.tsx (route prefix segment boundary); components/owner/ConnectYourSite.tsx, ShareKit.tsx and tests; lib/intakeLinks.ts; SiteSetupPage.tsx; CleanerStubPage.tsx and PublicRequestPage.tsx; English/Spanish dictionaries; HTTP/localization tests; vercel.json (disable automatic deployment for this branch).

## Deployment and rollback — founder approval required

1. Deploy additive Convex schema/functions first. Existing frontend still works with the added backend surface. No bulk migration or codegen file hand edits.
2. Deploy frontend plus Vercel HTTP handler next. It calls the new query, so frontend-first deployment can produce unavailable hiring routes.
3. Run fixture-based smoke tests before production publication; then founder validates approved live behavior.
4. On rollback, keep the additive backend and availability field. Reverting the old cleaner mutation removes explicit disable enforcement; reverting the old HTTP/frontend restores publication coupling. Do not roll back the backend blindly: retain availability enforcement or ship a compatibility fix. Avoid rolling back schema while documents carry the new field. Request tokens and submitted canonical records need no migration.

Automatic Vercel deployment is disabled for codex/connect-your-site-v1. This PR must not be merged or deployed until founder approval.

## Founder smoke checklist

- Open My Site for an unpublished business; generate, copy and open its request link.
- Enable applications; open the application URL without publishing a marketing page; confirm the company name and no marketing back link.
- Submit synthetic request/application data in an approved test environment; verify canonical records and request notification.
- Publish/unpublish; confirm enabled applications remain available and marketing pages follow publication.
- Disable applications; confirm public query, form and direct mutation refuse access; publish again and confirm disabled remains disabled.
- Verify a legacy published fixture retains availability and an unpublished fixture stays disabled.
- Verify slug editing is blocked while applications are enabled; review the historical-link warning before disabling/changing.
- Test Copy/Open/QR, English/Spanish, mobile and all eight existing templates/preview controls.
- Confirm HTTP 404/503/noindex behavior, draft privacy and request add-on rejection across tenants.
