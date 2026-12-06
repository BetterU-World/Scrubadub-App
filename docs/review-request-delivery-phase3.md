# Review request delivery — Phase 3 foundation

Development only. No production access, real email, merge or deployment is authorized by this PR. Based on Phase 2 merge 42b7a0c. Branch `codex/review-request-delivery` has automatic Vercel deployment disabled.

## Scope and explicit delivery blocker

This is the safe foundation permitted by the Phase 3 request when communication safeguards are missing. **No invitation can be sent.** `reviewRequests.dispatch` is an internal database mutation with no email/action/provider call. Valid due requests become `failed` with `communication_foundation_required`; invalidated requests become `cancelled`. The owner interface says preparation is not sending. There is no environment-variable escape hatch, provider retry, automatic replay on enablement, or claim of delivery/engagement. Optional future `sentAt`/provider ID fields are never populated by this implementation. States are scheduled, failed, cancelled; sent/delivered tracking belongs to the blocked follow-up, not a simulated success here.

Relevant existing infrastructure was inspected, not replaced:
- `convex/lib/email.ts`: pinned Resend transport, platform mailbox configuration and `getOperationalEmailHeaders` branding. This is operational/transactional transport; no review-invitation permission or unsubscribe path was found.
- `convex/lib/operationalEmailResult.ts`, `operationalEmailDelivery.ts` and `subscriptionNotices.ts`: provider outcome classification, durable claims and bounded provider retries. These do not supply invitation-specific communication permission or suppression enforcement.
- `convex/http.ts`: no Resend bounce/complaint/unsubscribe handler. No general customer communication preference/suppression model was found on `clientUsers` or `clientRelationships`. Assessment marketing consent is a separate context and is not inferred for customers.
- Sender mailbox presence alone does not establish authorization to send company-branded promotional review invitations. No production sender configuration/account was inspected.

Resend documents a 24-hour [idempotency window](https://resend.com/changelog/idempotency-keys) and [suppression for hard bounces/complaints](https://resend.com/changelog/suppression-list-support). Neither is treated as proof that SCRUB has implemented recipient opt-out or company sender authorization.

## Canonical records and workflows

`reviewRequestSettings` and `reviewRequests` are additive delivery records, separate from the existing `clientFeedback`. Owner sessions and canonical company ownership govern every public API. No new reviews database, billing tier, public recipient projection, notification campaign or migration.

Owner Reviews & Feedback offers:
- Eligible client/service selection; exact current email, company, language and destination preview; explicit confirmation before preparation. Changed recipient/company/destination requires another confirmation. Ambiguous identity fails closed. Linked active clients must have established portal credentials, and conflicting relationship/client email is rejected; an unlinked active relationship may use its explicit valid email for a general invitation.
- Service-specific `/client/services?reviewJob=<jobId>` destination. Authentication and current service eligibility remain mandatory; only an eligible returned occurrence opens a dialog. Nonportal customers use the existing enabled permanent company link. Collection disabled or subscription ineligible prevents preparation, including portal invitations.
- Stable manual nonce retained on uncertain retries; one canonical request per job across manual/automatic sources. Same general recipient is limited to one prepared manual request per day regardless of rotated nonce, with a company-wide 20/hour preparation limit.
- Opt-in preparation OFF by default; immediate/24h/48h delay, default 24h. Explicit label says delivery is blocked. Disabling cancels unsent automatic records in bounded batches and generation-fences old work even after re-enable. Cancel/retry controls never bypass the blocker; provider retry is unavailable.
- Latest 50 history records, 50 active relationships and 50 approved occurrences (creation order, not a full historical search). Scheduled is not sent; failed/blocked and cancelled are explicit. Recipient email is owner-only, not public.

Exact automatic triggers: `mutations.forms.approve`, only when the verified actor has owner role and the submitted job becomes finally approved; and `mutations.jobs.ownerCompleteJob`, after authorized owner self-completion patches approved state. Worker submission, checklist changes, initial creation, manager approval, and approval replays do not schedule. There is no historical scan on activation.

Scheduling and deduplication occur in the approval transaction using indexed reads/OCC and the existing Convex scheduler. Automatic eligibility reuses `serviceReviewEligible`, verified company/client/location relationships, canonical subscription entitlement, completed original shared-job handoff and copied-job exclusion. A 90-day reservation spans occurrences and multiple relationships using both stable client identity and normalized recipient email within a company. Cancelled/blocked requests retain the reservation conservatively; they cannot open an invitation storm. Manual service requests also prevent an automatic duplicate for that occurrence. Shared handoffs incomplete at original owner approval are skipped; there is no delayed backfill or trigger on partner completion.

Before due processing, revalidate collection, entitlement, relationship, portal account, current email/company/destination, service eligibility, already-reviewed state and automation generation. Identity changes cancel rather than retarget. The foundation assigns stable provider idempotency references but never contacts a provider or uses them to infer receipt.

`submitService` links the resulting feedback ID only to the matching company/job/relationship/authenticated reviewer request. It cancels pending requests when the service review is completed. No completion, click or email engagement is inferred from anonymous general feedback or URL navigation. Publication consent remains separate, optional, unchecked and server-enforced; no auto-publication or request token changes.

## Smallest safe follow-up to enable delivery

Keep this request ledger, approval hooks and scheduler. Add the following bounded invitation-specific capabilities through the existing Resend/HTTP transport, rather than a new queue or marketing product:
1. Explicit company sender authorization and verified mailbox/domain identity, appropriate branded sender/reply-to, and approved invitation classification/content. Do not label a promotional invitation as a transactional job notice.
2. An authoritative customer invitation communication preference/permission policy, company-scoped opt-out and suppression lookup (covering shared recipient identities), and a secure unsubscribe mechanism in EN/ES. Unknown permission must not be inferred from portal access, email presence, past feedback or testimonial publication consent. Founder/product disposition on the applicable permission policy is needed before enabling sends.
3. Authenticate Resend event signatures in the existing HTTP router; deduplicate event IDs and map provider message IDs to these canonical requests. Persist/enforce bounce, complaint and unsubscribe suppressions before every attempt. Do not remove provider suppressions or infer permission from missing events.
4. Reuse existing outcome classification and claim/finish patterns: freeze recipient/content/destination, atomically lease attempts, keep the same provider key and payload within a bounded window shorter than 24h, classify uncertain responses separately, and prohibit blind retries outside that window. Provider accepted is not delivered; do not infer opens/clicks or review completion.
5. Test with fake providers, concurrent claims, accepted-but-response-lost outcomes, expired leases, provider replay/window expiry, opt-out/complaint races and cancellation immediately before the external call. Set an explicit stop boundary for already in-flight sends. Never automatically drain records prepared while this blocker exists: require a new owner-confirmed activation generation/disposition.

These prerequisites are a release blocker for actual invitation delivery. This PR intentionally does not implement the follow-up, sender onboarding, webhook policy or new permission policy.

## Validation and rollout

Synthetic Convex tests cover owner/tenant boundaries, recipient/service eligibility, defaults/delay, cooldown concurrency, duplicate approvals, both owner approval triggers, manager exclusion, cancellation, changed recipients, already-reviewed completion linkage and shared jobs. Transport spies prove no provider can be called. UI tests cover EN/ES confirmation, uncertain preparation recovery, unavailable states, history, settings and eligible service deep links. Existing Phase 1/2 feedback/consent/publication regressions remain included. No live-provider failure recovery is claimed tested or implemented.

Local mocked-browser verification: EN/ES at 320, 390 and 1280px, no horizontal overflow or runtime exceptions, focus inside the confirmation dialog, and confirmed preparation feedback. External requests blocked, no backend connected. This is not connected end-to-end or production acceptance.

Future authorized rollout: complete acceptance and full CI; deploy additive request settings/ledger schemas and indexes plus compatible backend functions first; verify schema/index readiness and existing feedback/approval compatibility; only then activate the matching frontend. Keep sending blocked. Delivery enablement requires a separately reviewed follow-up above. Preserve Phase 1/2 consent, tenant, permanent identifier, optional requestless-feedback schema and rollback boundaries. Prefer forward correction; no backfill, historical auto-requests, token rotation or data deletion.

Founder acceptance checklist (not claimed complete): owner vs manager permissions; blocked manual preview/confirmation in EN/ES/mobile; no sent claims; preference defaults and 24/48h/immediate preparation; disable/re-enable cancellation; new final owner approvals only; duplicate/cooldown/shared-job behavior; existing request link, private/unknown-consent exclusion, consented publish/unpublish, portal access and service reviews. Actual delivery acceptance must wait for the follow-up and an explicitly authorized safe test context. No Phase 4 work.
