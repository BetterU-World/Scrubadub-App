# SCRUB legal publication implementation plan — final-review preparation

**Prepared December 5, 2026. Specification only; no runtime or live legal change.** L01–L05 and D01–D08 directions are approved. #355 holds the equivalent publication candidates; #354 holds additive subscription engineering and the [coordinated release plan](subscription-reliability-v1-coordinated-release-plan.md). Neither direction approval nor this specification authorizes publication, deployment, production writes or activation.

## 1. Publication candidates and remaining factual holds

Operator: **Scrubadub Solutions LLC**, software brand **SCRUB**, initial US customer focus. The exact-name Florida filing is active; the official link is in the coordinated plan. The intended current legal-notice postal address must be confirmed before publication. No unconfirmed personal address is copied into committed legal text. Both languages carry the same explicit address hold and have no live effective date/version.

Refund direction is settled: discretionary subscription requests case by case, mandatory rights preserved, no automatic guarantee or blanket prohibition. Source-backed direct online client-invoice application fee is $0 below $30 USD and $2 at/above $30, taken from merchant proceeds when that function is separately enabled (`convex/lib/invoiceStripeContext.ts`, `invoicePaymentInternal.ts`, `lib/invoiceCheckoutConfig.ts`). Stripe's [direct-charge documentation](https://docs.stripe.com/connect/direct-charges.md?platform=web&ui=stripe-hosted) distinguishes merchant proceeds, application fees and separate processing charges. Legacy settlement creation endpoints are retired (`actions/settlements.ts`); do not label this a universal settlement fee. Actual merchant fee agreements, pre-authorization disclosures and applicable rights still require final review; no payment, price or provider setting changes here.

Required final legal review is narrow: address/contact sufficiency; actual US state/business-versus-consumer scope; material-change advance notice and any renewed assent; necessary data-processing/provider contracts and personal-data limits; and enforceability of remaining liability/indemnity/content provisions. No English-precedence, arbitration or new monetary liability cap is introduced. Do not ask again for L01–L05 directions.

## 2. Current implementation and necessary changes

| Surface | Existing evidence | Required separately authorized change |
| --- | --- | --- |
| Public legal routing | `PrivacyPage.tsx` / `TermsPage.tsx` contain hardcoded English; App.tsx routes `/privacy` and `/terms` from more than one shell. | Render the same approved version in EN/ES from every entry point. Preserve `/terms#subscriptions`, public/no-login access, mobile/keyboard conventions and role-independent readability. No dashboard redesign. |
| Language-specific documents | No equivalent live Spanish full documents established. | Provide explicit language links and correct document language. Keep version parity, numbered sections and effective-date/time-zone presentation equivalent; do not silently mix languages or add an English-controls clause. |
| Immutable history | March header and November recurring version exist; current aliases are mutable. | Add version-addressable, immutable final document payloads, e.g. `/legal/{privacy|terms}/{version}/{en|es}`, with current aliases pointing to the selected approved version/language. Archive the exact available prior text. If a historical variant is not provable from source/history, mark it unavailable rather than invent it. |
| Purchase consent | `subscriptionDisclosure.ts` uses `scrub-recurring-2026-11-11-v1`, required Stripe terms consent and `/terms#subscriptions`. Candidate Checkout attempts retain `termsVersion`, disclosure/consent text and signed-provider confirmation. | Prospectively bind the exact displayed recurring and relevant legal versions/language/payload hashes to new approved purchases. Update live constants/links only with publication authorization. A signed recurring acceptance is not fabricated full-document or marketing assent. |
| Existing/returning customers | Existing consent is historical; full new-terms acceptance for all users is not established. | If qualified review requires renewed assent, use a narrow existing UI flow with verified actor/company authority and immutable evidence. Do not infer assent from login, an old payment event, old consent version or publication alone. Preserve history/financial/recovery/cancellation access as applicable. |
| Required change notices | Lifecycle email remains default-off; no legal-notice delivery certification is implied. | Specify audience, version/language, required channel, advance window and outcome evidence under separate authorization. Reuse approved existing notice/communication mechanisms where adequate, not a new outbox system. Failed or uncertain required delivery remains unresolved until the applicable process addresses it. |
| Portal/provider links | Default Stripe Terms/Privacy URLs unset; winner configuration absent. | After legal publication approval, separately authorize exact verified URLs and provider changes. Do not claim portal links are configured or silently activate a winner offer. |
| Fees | Direct invoice fee frozen/server-checked; paid-record fee display exists. | Verify merchants receive the right scope/amount/basis before the relevant authorization. A post-payment fee record alone is not proof of pre-authorization disclosure. Propose a focused correction separately if the actual flow lacks the required disclosure; do not alter amounts in this legal task. |

## 3. Version and payload contract

A publication release manifest must distinguish **review-file digest** from **published payload digest**. The tracked review manifest records approved directions and exact Markdown candidate hashes only. Its production version/date/address and notice/assent disposition are unset; `publicationAuthorized` and `activationAuthorized` are false. It is not an executable deployment configuration or customer consent record.

At separately authorized publication:

1. Confirm final address and qualified review; remove review-only/editorial banners from customer payloads. Resolve every publication hold. Retain the future-effective addendum's announced timing/conditions accurately; never imply inactive gates are enabled.
2. Freeze the exact final EN/ES payloads and render them. Assign distinct prospective document/recurring-disclosure versions, publication timestamp and effective timestamp only from the approved notice/release plan. Do not reuse November's version for different terms or change old dates.
3. Hash the exact published content in a defined format and store the version/language/render contract. Verify aliases, immutable routes and the terms fragment serve that content. A Markdown review hash must not be asserted as a rendered HTML acceptance hash.
4. Keep archived prior content and existing consent fields immutable. New text and prospective evidence are additive. Handle old/open Checkout attempts under their original frozen version: do not relabel, silently mutate or record new acceptance against them. Review version-aware compatibility/reuse fencing and permitted closure/replacement separately if needed.
5. Verify actual hosted Checkout and portal disclosures against the published version, dates, selected price/promotion and zero/new-trial status before release. No successful historical scenario is repeated unless implementation changes affect it.

## 4. Notice and prospective assent evidence

Qualified review must classify actual affected cohorts and material changes. Record the applicable source/rule, notice channel/language, version, required advance window, earliest effective time, affirmative-acceptance requirement or lawful alternative and the evidence needed to resolve delivery uncertainty. US business focus alone is not proof that every consumer rule is inapplicable. The coordinated plan links current NY/CA/federal examples; no universal lead time is invented.

Where assent is required, propose the smallest suitable extension of existing consent/audit architecture after authorization: authenticated actor and company authority, document purpose/version/language/payload hash, server timestamp, explicit user action, relevant provider confirmation and provenance. Use immutable append-only evidence rather than overwriting an earlier acceptance. Do not log credentials or unnecessary personal data. Role/tenant authorization stays server-authoritative.

Separate recurring-payment consent, general Terms assent, privacy-notice acknowledgment, any actual consent-based processing and optional marketing permission. A privacy notice is not automatically an opt-in legal basis. Showing a notice is not necessarily acceptance; a click is not provider-confirmed payment. No generic owner override, billing entitlement or parallel notification system is added.

Do not impose a blanket new-terms login wall on workers/clients/partners or on permitted historical, settlement, billing recovery, privacy-request and cancellation actions. If a new action legally needs assent, identify the specific actor/operation and preserve existing authorization; do not grant access merely because a notice was accepted. Global strict mode remains off until all affected cohorts satisfy applicable prerequisites. This is an operational release checklist, not a new per-company enforcement flag.

Material legal notices to real customers require their own approved send/audience/channel plan; the founder's direction approval is not permission to email them. Do not use the certification inbox/key budget to contact customers, replay historical lifecycle messages, imply delivery when only accepted, or mix required notice with optional marketing. Existing mail gates, immutable attempt evidence and D08 ownership remain intact.

## 5. Coordinated technical/legal ordering

Follow the six stages in the coordinated plan: close blockers; deploy approved additive backend/indexes and matching frontend with new gates disabled; publish separately approved bilingual versions and implement applicable notice/acceptance handling; perform separately approved reconciliation/classification; activate global strict only after technical and legal prerequisites; activate SCRUB lifecycle communications separately after ownership/monitoring verification.

Passive code may precede the legal effective date. No stage automatically schedules or authorizes the next, and publication does not itself enable enforcement. Preserve launch cutoffs and default-off controls. Record any legal effective time separately from code deployment and notice time; do not choose same-day activation for convenience. No actual publication, notice delivery, consent migration, classification write or activation occurs here.

## 6. Focused implementation validation required later

For any later authorized runtime change, verify actual language/version rendering from owner, worker, client, partner and public direct links; keyboard/mobile and screen-reader document structure; immutable prior-version retrieval; exact EN/ES policy equivalence; document/hash and price/renewal disclosures; preserved historical consents; authenticated/tenant-isolated prospective acceptance; version-aware open Checkout behavior; continued recovery/cancellation/history/financial access; and stop conditions for missing notice/acceptance or uncertain delivery. Use existing architecture/projections and real behavior, not independent entitlement predicates.

Run only affected focused tests during implementation, then the appropriate final gate once runtime is frozen. The 2,979-test runtime certification, provider winner/Connect/mail and synthetic restore evidence is reused now; this document-only update invalidates none of it. No new tests that mirror an unimplemented design are added.

## 7. Publication hard holds

- Verified current postal notice address and any required additional contact details.
- Final qualified review of actual US scope, material changes, notice/assent, necessary data contracts and contractual provisions.
- Verified actual merchant/provider fee disclosure and final approved language/payload.
- Authorized runtime implementation of localization/immutable versions and required prospective notice/acceptance handling, with successful affected validation.
- Exact final prospective versions/publication/effective dates, audience/channel and explicit publication authorization; unresolved required notice/assent blocks strict activation.
- Remaining certification/backup/configuration/classification evidence and separate production execution approvals in #354.

These are factual/implementation/execution holds, not reopened D01–D08 or L01–L05 votes. Until they close, the documents are final-review publication candidates with explicit holds, not approved for unattended publication. No backup, recovery, delivery or compliance guarantee is introduced.
