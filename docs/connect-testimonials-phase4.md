# SCRUB Connect testimonials V1

Development-only Phase 4, based on main `418e5436` (Phase 3B infrastructure). No production deployment, customer-record access, email, or invitation authorization/configuration changes. Review invitation sending remains outside this change.

## Identity and owner workflow

Reuse `companyReviewLinks.publicId`: an immutable random 160-bit locator, indexed by company and public ID. Display activation is a separate optional `displayEnabled` field, default false. Collection continues to use `enabled`. Shared mutation-only provisioning checks collisions including orphaned locators and relies on Convex transaction conflict retries for concurrent creation. Reads never provision. No IDs are rotated or reassigned; renaming, slug changes, unpublishing and disable/re-enable preserve the locator. Display-first provisioning leaves collection disabled. No new tier or testimonial database.

Owners use Reviews & Feedback → SCRUB Connect · Testimonials: configure appearance, explicitly enable, preview, copy/open the hosted URL, or copy iframe markup. Connect Your Site links to this existing section. Managers gain no controls. Enabling and public reads use canonical company subscription eligibility, including the existing enforced/shadow policy; missing/deleted/ineligible companies are unavailable. No new entitlement interpretation is introduced.

Public URLs:

```text
https://scrubscrubscrub.com/c/testimonials/<40 lowercase hex characters>
https://scrubscrubscrub.com/c/testimonials-embed/<same identifier>
?theme=light&layout=cards&limit=6&lang=en
```

Allowlisted options: theme `light|dark`, layout `cards|list`, integer limit 1–12, language `en|es`. Owner presets offer 3/6/9/12 testimonials and 320/480/640/800/1000/1200px heights; generated iframe height must be an integer 240–1200. Unknown or repeated parameters fail closed. URL options override saved appearance, so previously copied codes retain their chosen appearance; canonical publication changes require no replacement code.

## Canonical projection and privacy

`lib/publicTestimonials.ts` extracts the existing microsite selection, ordering and ownership logic. All surfaces require reviewed status, owner-selected `featuredOnSite`, and the existing complete `testimonial-v1` publication consent predicate, including customer-authorized display name. Canonical requestless feedback and legacy request-owned feedback participate in the same newest-first ordering. Collection activation and microsite publication/reviews-section settings do not control external display activation.

The new anonymous query returns company name, permitted logo, appearance, freshness deadline and at most 12 `{rating, comment, displayName}` entries. No feedback/request/job/client IDs, private names/emails, timestamps, notes, provenance, aggregate score/count or verified-service claims. Text is React-escaped, comments clipped to 1000 characters, display names already bounded by consent validation, company names to 200. Branding uses published microsite assets/name only when published; otherwise the public company name and no unpublished logo. Logo URLs require HTTPS and no URL credentials.

Public reads are bounded. Connect fails unavailable rather than returning an incorrect partial top-N if it encounters more than 500 direct candidate rows, 4000 company requests, or 2000 legacy candidate rows. These are new-display-only safety budgets, not a migration or assessment of production data. Large histories may therefore be unavailable even with otherwise eligible testimonials. The existing microsite path retains its prior exact selection behavior, including histories beyond 2000 requests. Any future optimization must preserve ownership, consent and exact ordering; do not silently truncate historical requests.

## Framing and public entry point

Both routes use a separate `testimonials.html` entry. It imports no App, session/auth context, i18n storage singleton, analytics or service-worker registration. It creates an anonymous Convex client and performs only `testimonialDisplays.getPublic`; there are no submission controls or mutations. No third-party cookie or local/session-storage dependency, external SDK, resize script or postMessage protocol. Existing root service workers, if already installed in a first-party context, retain their existing network-first behavior; this entry does not install one.

The global CSP value and all non-framing security headers are retained. X-Frame-Options DENY moves to a negative-lookahead rule excluding **only** `/c/testimonials-embed/[a-f0-9]{40}`. Hosted, collection, login, owner/worker/client/admin/billing, malformed and physical HTML paths remain DENY. The existing CSP contains no `frame-ancestors` directive; no conflicting CSP is added. The exact embed response has no XFO, retains CSP/nosniff/noindex, and adds `no-store` plus `no-referrer`. Hosted HTML is also `no-store`. Global CSP `frame-src` remains unchanged (it controls children, not ancestors). This intentionally permits arbitrary external ancestors only for the public embed; no authenticated app controls are rendered there.

Before changes, safe production HEAD checks on `/`, `/login` and an invalid collection URL observed DENY and the existing CSP with no frame-ancestors. Candidate headers were tested via the official pinned Vercel routing compiler and real local HTTP responses. This is representative local evidence, **not** a deployed Vercel verification. Actual Vercel rewrite/header precedence and post-rewrite XFO absence are mandatory release acceptance checks; stop if the embed receives DENY or sensitive routes lose DENY. No remote preview was deployed.

## Update, revocation and builder limits

Open connected views use the reactive canonical query. Publication/unpublication, consent revocation, display toggles and eligibility record changes update without replacing iframe code. A query refresh identity changes at most every 30 seconds (or an earlier eligibility deadline), with a refresh on visibility return. The client stops rendering an expired payload while waiting for a fresh result. Server time controls entitlement checks; client refresh keys only request reevaluation. No persistent testimonial cache or long-lived HTML cache is introduced.

New loads/browser refresh query current canonical state. A disconnected view can temporarily retain its last result until its freshness deadline and browser timer runs; suspended/background tabs can defer processing. Reconnection/foreground refresh reevaluates eligibility. Do not promise instantaneous revocation, removal from screenshots, or control of a third-party site copying already-public text. Clock skew may conservatively show loading/unavailable.

An iframe has fixed height and may scroll internally; width is responsive. Builders must accept iframe HTML, allow the SCRUB origin in their own policy, and keep the markup. No universal Wix/Squarespace/WordPress/etc. compatibility claim; those builders were not tested. Owner appearance preview is public data only and shows unavailable while disabled. English and Spanish strings cover owner instructions and public states.

## Evidence and reproducibility

- Automated Convex synthetic fixtures: default-off/no read provisioning, independent switches, concurrent locator provisioning, stable rename/slug/disable lifecycle, owner/manager and tenant boundaries, canonical entitlement/deletion, consent/private/legacy/ownership exclusions, microsite projection equivalence, unpublication preservation, public branding, size limits and exhausted read budget.
- React/jsdom: EN/ES configure/enable/disable, canonical preview, open/copy URLs and iframe, failure messages, ineligible/manager controls, safe plain text, empty/unavailable, strict appearance parsing and disconnected payload expiration.
- Compiled Vercel route tests: exact embed exception and protected-path matrix, unchanged single CSP, no conflicting ancestors/XFO, branch auto-deploy disabled.
- Focused compatibility suites include Phase 1 feedback, Phase 2 universal reviews, owner inbox, Connect Your Site and resource CSP. Both typechecks, frontend production build, diff check and full GitHub CI are required for the reviewed commit. The existing frontend app chunk-size warning remains.
- `node scripts/verify-connect-testimonials.mjs` builds the actual public/owner components with explicitly fake Convex/auth providers, starts two distinct local origins, applies compiled production header rules, and uses headless Chrome. Windows Chrome is expected at its standard Program Files path. No real backend or customer data is connected. All external network requests are rejected. Ten EN/ES/mobile/desktop cases check plain-text rendering, zero widget storage calls, no overflow, protected login frame refusal, canonical-fixture withdrawal, disable/re-enable, owner controls and screenshots. Local evidence: `artifacts/connect-testimonials-phase4/browser-results.json` and screenshots (untracked).

There is **no connected browser-to-Convex evidence** and **no candidate production verification**. Fake provider updates demonstrate UI behavior, while real backend predicates are exercised independently in convex-test. No live email/provider behavior was exercised or changed.

## Backend-first release and rollback

This draft is not release authorization. Keep `git.deploymentEnabled["codex/connect-testimonials"] = false`; do not merge or deploy in this task.

After separate founder release authorization:

1. Reconfirm exact reviewed head, passing CI, current-main compatibility, protected branch deployment behavior, authenticated production targeting `canny-spider-91`, and an exact-source production dry run.
2. Deploy additive optional schema fields and compatible backend functions first. This phase adds no new indexes; verify existing `companyReviewLinks.by_companyId/by_publicId` and feedback/request publication indexes remain ready. Verify Phase 1/2/3A/3B compatibility without customer-record mutations or emails.
3. Only after backend activation/readiness, merge by repository conventions and monitor the intended Vercel frontend deployment. Reconfirm exact source correspondence.
4. Verify actual production response headers on embed, hosted, collection, authenticated and malformed paths, including rewritten response behavior. Perform safe invalid-link/localization smoke tests. Keep invitation delivery disabled; no email flag/policy changes or historical replay.

Prefer a forward correction. If frontend rollback is needed, leave additive schema fields, stable locators, requestless feedback support and Phase 3B suppression/webhook compatibility intact. Never restore a backend requiring every feedback record to have a request, drop consent enforcement, rotate tokens, delete historical selections, or deploy an old schema that rejects new display fields. Disable the affected display through an authorized test/owner context where appropriate; don't erase canonical records. No rollback has been performed by this development task.

## Founder release acceptance (outstanding)

- Review fixed-height embed and EN/ES copy; accept the explicit read-budget limitation.
- Use authorized isolated/connected accounts to confirm owner save→public query→external iframe, then publish/unpublish and disable/re-enable against actual Convex subscriptions.
- Check authenticated owner/manager boundaries and entitlement transition behavior in a connected test context; synthetic tests are not production acceptance.
- Verify the intended Vercel deployment's actual header/rewrite behavior, public backend wiring, invalid URLs, branding, and representative target website-builder paste flow.
- Confirm release ordering and unchanged Phase 3B disabled sending in the authorized release workflow. No customer email, migration, historical request backfill, production-wide data assessment or other Connect component is part of Phase 4.
