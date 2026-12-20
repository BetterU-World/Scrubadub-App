# Historical client association in invoice creation

## Eligibility and evidence

Only a verified company owner can associate one approved standalone residential cleaning that has no client. The job must have recorded completion and approval times, a verified residential property and a valid saved service-contact email or full phone number. The selected active residential client must match every populated contact channel. A populated saved name must match the client's name or primary contact. Matching normalizes whitespace/case, telephone punctuation and the North American +1 prefix. Names or the property's current client alone never establish eligibility.

The canonical create_job audit must be contemporaneous with job creation. Old update_job audits did not record which fields changed. Any such prior edit is conservatively ineligible because a former property or customer change cannot be reconstructed. Missing creation audits, invalid execution snapshots, conflicting current property relationships, incomplete historical contacts and uncertain provenance require separate review. The owner must explicitly confirm the actual customer and provide a 20–1000 character explanation. A newly created client is never automatically associated.

Exclude existing client IDs, all customer charges including zero, offers including reverse references, consent, pricing snapshots/revisions, no-charge decisions and all invoice history including void and legacy jobIds arrays. Commercial, maintenance, shared/partner, recurring, calendar-derived, request/proposal/red-flag-linked jobs and inherited add-on terms are excluded. Reverse shared-job, settlement, occurrence and calendar reservation references are also checked.

Financial settlement restrictions still apply. History reads are bounded to 100 job audit events and 500 company invoices. Exceeding either limit fails closed and is reported as requiring review. This intentionally does not repair every historical record.

## Atomic operation

historicalClientAssociation.inspect is owner-only. historicalClientAssociation.associate independently authenticates and reruns all eligibility reads in one mutation. A concurrent association, offer, invoice or relevant job change conflicts with those reads and must pass a fresh evaluation.

The transaction writes one existing auditLog event and patches only job.clientRelationshipId. The audit records company, owner, job, timestamp, previous null client, selected relationship, property context, operation version, saved-contact reference, matched field names, owner explanation and explicit confirmation. Contact values are not copied into the audit.

Execution evidence, contacts, property associations, other jobs, workers, checklists, photos, approval, compensation and settlement history remain unchanged. Association creates no price, agreement, invoice, invitation, notification or payment. The existing post-service quote, genuine agreement and createFromJob flow follows independently.

## UI and privacy

The existing selected-cleaning panel offers Associate client only to owners and explains eligibility failures. Managers receive owner-review guidance and retain their previous invoice permissions. The existing Clients form can create a client and return to the selected cleaning. It does not change the property or perform association.

After association, candidate readiness refreshes in place. The owner continues with ServicePricingPanel and ResidentialInvoicePanel. Pricing and invoice panels have distinct React keys so a readiness refresh and success message cannot duplicate pricing controls.

Existing portal authorization remains authoritative. Service history requires the job's relationship and current authorized location to agree. Its allowlisted projection includes service date, type, status and location, with no worker identities, internal notes, access instructions, documents or photos. An unlinked property remains unlinked. Other jobs keep their original relationship. Future invoice creation uses the existing bill-to snapshot and delivery rules.

## Property-edit bypass prevention

The general jobs.update mutation now rejects a different property for an executed, submitted, approved, cancelled or otherwise historical job, or one with customer terms or invoice/offer evidence. This prevents indirectly replacing the client's historical identity. The check precedes assignment and property mutations. Same-property retries, ordinary notes and untouched future scheduling remain supported.

## Release and rollback

Deploy the additive schema indexes and backend before frontend. Added indexes are auditLog.by_companyId_entityType_entityId, calendarReservations.by_linkedJobId and residentialOccurrences.by_jobId. No field migration or backfill is required.

Review in development with synthetic records. Check one eligible old cleaning through association, post-service pricing, evidence-based agreement, draft and explicit issuance. Check manager denial, stale evidence and portal projections. No provider payment validation needs repetition because those systems are unchanged.

Rollback by removing the frontend entry and disabling/removing the new association endpoint. Retain the property-change safeguard and indexes. Do not clear already-associated job IDs or delete audit events. Any later correction of a mistaken association requires explicit review of its subsequent financial and visibility history.

## Phase 4 usability checks

Observe an owner starting in Needs attention, deciding whether saved evidence is sufficient, creating a missing client through the normal flow and returning, recording an actual agreement and reviewing the invoice. Verify that ineligible jobs and manager guidance are understandable. Do not offer a fake-job or property-relink workaround. Standalone invoices and broader historical repair remain separate decisions.
