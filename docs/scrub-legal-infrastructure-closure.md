# SCRUB dormant legal infrastructure — closure sprint

December 5, 2026. Implementation stacked on legal review #355 (`c1fe3db9e2a5bd6fa5e9971a924af609a89c4152`), itself stacked on #354. D01–D08 and L01–L05 remain approved; no material discrepancy found. Current published legal text/dates and historical consents are unchanged. This is implementation, not publication or legal-compliance certification.

## State and routing matrix

| Surface / state | Behavior |
| --- | --- |
| `/terms`, `/privacy`, all roles/public | Existing English legal text, explicit language availability and capture link. Public legal routes bypass operational/login gates without changing other route authorization. |
| `/terms#subscriptions` | Preserved historical English subscription text even after later publication. Old frozen Checkout links never silently point to different terms. |
| `/legal/{kind}/capture-2026-12-05/en` | Immutable captured text, pinned source commit/source and payload hashes. Capture date is not a new effective date; no Spanish history fabricated. |
| Candidate version paths, EN/ES | Complete review documents only in local development with `VITE_ENABLE_LEGAL_CANDIDATE_PREVIEW=true`; backend and production frontend never serve candidates. No candidate acceptance. |
| Future final publication | New complete final bilingual payloads, verified address/review, exact version/publication/effective dates, approved release and `SCRUB_ENABLE_LEGAL_PUBLICATION=true` all required. Current release **null**, final history **empty**. Review/address holds fail readiness; flag alone cannot publish. |
| Future company Terms acceptance | Additional `SCRUB_ENABLE_PROSPECTIVE_LEGAL_ACCEPTANCE=true` and release-purpose approval; current owner session, exact tenant/version/language/hash, explicit affirmative action. Indexed append-only/idempotent server-timestamp evidence; no entitlement or access effect. No wall/new obligation activated. |
| Prospective Checkout | Legacy November recurring version, disclosure and fingerprint bytes preserved by default. Future reviewed context freezes exact Terms/Privacy version/locale/hash/path into attempt and consent; English references match existing English recurring copy. SHA-256 prospective fingerprint fits provider idempotency length. |
| Frozen Checkout / old consent | No rewriting. Changed-context attempt reuse fenced; existing consent rows immutable. New consent references derive only from matching stored attempt/provenance, never client document claims. |
| Recovery, cancellation, history, financial routes | Existing role/tenant/operation authorization retained. Only exact legal aliases and `/legal/` paths intercept. No new operational restriction or redirect. |

Public reads use per-open cache keys to refresh server projection, not client time, an independent timer or polling. Previously published final registry preserves immutable URLs after aliases move or current publication is off. Payload identity is SHA-256 of exact UTF-8 Markdown content, not rendered HTML. Add new payload versions for final wording; never relabel/edit a preserved capture or review candidate. General Terms, recurring-payment consent, privacy purposes and marketing remain distinct. Qualified review still determines any notice/acceptance obligation and effective date.

## Exact inventory

New files:

- `shared/legal/documents.ts`, `registry.ts`, `release.ts`, `checkout.ts`, `pinned-digests.json`, `README.md`: six preserved/review payloads, integrity, default-null release/readiness and frozen Checkout helpers.
- `convex/legalDocuments.ts`, `convex/lib/legalModel.ts`: validated public document reads, narrow owner acceptance and additive table model.
- `convex/lib/__tests__/legalRegistry.test.ts`, `legalAcceptance.test.ts`, `legalCheckoutCompatibility.test.ts`: integrity/defaults, real Convex auth/evidence behavior and Checkout compatibility.
- `packages/frontend/src/components/legal/LegalRouter.tsx`, `LegalAcceptance.tsx`, `legalCopy.ts`, `LegalRouter.test.ts`; `packages/frontend/src/lib/legalRoutes.ts`: lazy bilingual renderer, owner interaction, neutral errors and route behavior.
- This report and `docs/scrub-final-founder-action-package.md`.

Modified files:

- `convex/schema.ts`, `convex/_generated/api.d.ts`: additive indexed `legalAcceptances`, optional consent references, API typing.
- `convex/lib/subscriptionRecoveryModel.ts`, `convex/lib/subscriptionDisclosure.ts`, `convex/subscriptionRecovery.ts`, `convex/actions/subscriptionRecovery.ts`: optional frozen references and prospective version-aware disclosure/idempotency; old defaults retained.
- `convex/mutations/billing.ts`, `convex/http.ts`: frozen-attempt provenance for new consent; old rows untouched.
- `packages/frontend/src/App.tsx`: lazy public legal entry, existing staff-shell guards retained.
- `packages/frontend/vercel.json`: new branch automatic deployment disabled before push.
- `.github/workflows/ci.yml`: CI for the legal-review base of this stacked PR.
- `docs/subscription-reliability-v1-coordinated-release-plan.md`, `docs/subscription-reliability-v1-phase6-certification.md`, `docs/subscription-reliability-v1-release-blockers-dec-2026.md`: closure status and consolidated action-package link.

Original `TermsPage.tsx`, `PrivacyPage.tsx` and four review Markdown documents remain unchanged. Capture tests compare the legal heading/paragraph/list wording with the pinned original renderer. A capture is verifiable text, not proof of individual historical assent.

## Validation and evidence

Development: **33 tests / four new suites passed**, including actual convex-test handler/auth/database behavior, unauthorized/foreign/expired/revoked/inactive session rejection, exact purpose/hash, server timestamp/idempotence, readiness/translation holds, published history, old/new Checkout provenance, preserved evidence, EN/ES neutral retry and owner switching. **114 tests / six legal/billing suites passed** before the final public-query cache-key addition; all 33 affected new tests passed after it. Existing client/staff/security-shell suites passed after correcting an invalid test-only inactive-status fixture; security assertions retained.

Actual isolated `hushed-ant-607` update succeeded with the new index. Public API smoke verified archived Terms/Privacy hashes, null current aliases, candidates unavailable and default-off acceptance rejection. No final legal approval was fabricated in the backend; positive synthetic final/acceptance/Checkout behavior is tested through convex-test. No successful provider scenario was repeated.

Actual 390×844 browser check: full Spanish Terms/Privacy, single H1, main document language, visible review warnings, Enter-operable EN/ES links, no horizontal overflow, English preview and preserved historical `#subscriptions` text/notice. No candidate acceptance rendered. Local screenshot `tmp/closure-legal-es-mobile.jpg`. Scoped React and Convex review completed: lazy content chunk, semantic keyboard/touch controls, actor-bound UI reset, existing authoritative session/tenant auth, indexed bounded writes, no operational model. Local dev server stopped afterward.

Final frozen-runtime gate: **3,012 tests passed, one skipped (284 suites passed, one skipped)**; frontend and Convex TypeScript checks passed; safe `npm run build:frontend` passed, including 24 public HTML documents. Exact-head GitHub CI results are recorded in the PR validation section; local evidence is `tmp/closure-final-*.log`. Whitespace validation includes staged new files. Root build/deploy is never run. Previous 2,979-test certification, real payment failure/recovery, replay/race, Connect, Resend provider-ID/uncertain-ack and synthetic restore evidence is reused where unaffected.

## Remaining dependencies / safeguards

The [single founder package](scrub-final-founder-action-package.md) replaces scattered remaining-action lists: actual backup/hosting/retry/mail settings and exact quote inputs, address/counsel review, private individual classification, release order and stage-specific holds. Fee/merchant readiness is a separate financial-feature hold, not a universal subscription release dependency.

Original unpaid episode and Dec 6/7 4:22:40 PM Eastern real 48/72h observations remain intact/future. Use the existing authenticated read-only helper at the actual boundary; distinguish shadow projection from enforcement/scheduler evidence. No future result invented. Isolated external kill/cron isolation, absent provider credentials, default-off subscription/mail/publication/acceptance gates retained. **28/30 mail attempts**, no key or send. No production mutation/export, paid provisioning, merge, production deployment, legal publication/customer notice or enforcement/mail activation. GO for nonproduction review after final checks; production stages held per founder package.
