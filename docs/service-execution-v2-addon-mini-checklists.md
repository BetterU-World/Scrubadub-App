# SEV2-04 — Add-on mini checklists

Status: implemented after the founder approved the financial-only boundary. Validation and publication results are recorded in this document and the draft PR. No merge, manual deployment or SEV2-05 work.

## Verified baseline and preservation

Remote main is 9ef96f69884c86d5a9e4706e768361c222cb4efd, the merge of PR #370. The focused reference-authorization head ee31abd26af0fd7fb2ea5fc36a23b0190a1be037 is a verified ancestor. Isolated worktree .worktrees/sev2-04-addon-mini-checklists uses codex/sev2-04-addon-mini-checklists. Root generated contracts, artifacts, stashes and existing worktrees are preserved.

## Baseline lifecycle findings (before implementation)

- companyAddOns is the tenant catalog. Its verified owner/manager management API uses canManageBusinessConfiguration and operational-configuration subscription gates. It supports flat, starting_at and per_unit prices, active/public status and archive/restore.
- Public/client selections persist requestedAddOnSnapshots with sourceCompanyAddOnId, name, price method/amount, optional quantity and unit label. Selection versions guard changed catalog pricing; quantities are 1–999 and request selection count is bounded at 20.
- Proposal addOnLineItems have stable lineItemId, sourceType and optional sourceCompanyAddOnId/sourceClientRequestId. Catalog/request lines preserve identity; custom lines deliberately cannot have catalog identity. Proposals permit up to 50 lines. AcceptedProposalAddOnSnapshots copies accepted immutable commercial lines into direct jobs, service agreements and recurring schedules. Billing cadence never implies execution applicability.
- Direct jobs createCanonicalJob receives acceptedProposalAddOnSnapshots before captureJobRequirements. Quick creation shares the canonical boundary; its direct quote is created after the initial job capture and carries financial-only detached lines.
- Client request scheduling createJobFromClientRequest currently copies requiredAddOnSnapshots from requestedAddOnSnapshots, discarding catalog identity. It can separately use an accepted proposal or service price offer for financial pricing. Therefore financial and operational representations are already distinct; reconstructing identity from names would be unsafe. A future implementation may preserve exact source identity prospectively at this transaction boundary, but historical detached records cannot be guessed/backfilled.
- Recurring commercial generation explicitly selects every_job plus the applicable first_job lines, assigns per-job snapshot IDs and captures afterward. Its current preparedRequirements is computed before job-specific add-on selection; composition must account for that rather than reuse a base-only prepared body across differing jobs. First-job execution dates and retry semantics are protected.
- Partner sharing deliberately removes foreign commercial/configuration identity and transfers a recipient-owned operational requirement body and job-scoped photo aliases. Onward sharing must use that body, not resolve recipient/source catalog names.
- Invoice line items use immutable accepted-proposal financial copies or verified accepted job pricing. The add-on workflow record explicitly treats accepted proposal lines as authoritative downstream commercial data; no live catalog repricing is allowed.
- General jobs.update does not expose a catalog-selected add-on replacement argument. The actual supported post-creation add-on editing surface is ServicePricingPanel → servicePriceOffers.issue/respond/recordOutsideAcceptance/confirmDeliveredAddOns. This is the unresolved boundary below.

## Material decision: financial quotes versus operational service scope

Evidence locations:

- convex/mutations/servicePriceOffers.ts: pricedAddOns accepts name, amountCents, quantity and unitLabel only; no catalog or stable source-line identity. pricingActor grants owner or manager canManageSalesAndCommercial, independently of canManageBusinessConfiguration.
- issue rejects cancelled or invoiced jobs but deliberately supports submitted/approved jobs, marking their offers post_service_quote. It also allows a future confirmed job that already has a prepared form.
- applyAccepted updates financial fields only. It does not change requiredAddOnSnapshots, acceptedProposalAddOnSnapshots, executionSnapshotId or forms/items.
- confirmDeliveredAddOns records financial add-on delivery confirmation for the accepted price revision without requiring corresponding canonical execution tasks/evidence.
- packages/frontend/src/components/owner/ServicePricingPanel.tsx exposes add/remove/edit quote lines and “Confirm these add-ons were delivered.” These are supported user flows, not hypothetical arbitrary database edits.
- convex/jobRequirements.ts intentionally refuses ordinary requirement refresh once forms/activity exist, on same-day/past jobs or shared recipient jobs. Rebuilding prepared forms to match late financial edits would violate the approved historical boundary.

A quote rename/removal can be a financial correction or an actual service-scope change. Current detached IDs cannot prove which, or identify a mini checklist. Automatically resolving names is prohibited. Treating every accepted quote replacement as an execution change would require new catalog identity and scope intent, potentially new permissions, and a policy for active/completed work. Blocking existing late edits would change protected commercial behavior. Keeping execution frozen without explaining this distinction could mislead staff about the scope a newly accepted price represents.

### Real-handler evidence

convex/lib/__tests__/servicePricing.test.ts adds two characterization cases under “SEV2-04 scope decision evidence.” Synthetic fixtures select catalog Oven, schedule through the real handler and materialize the canonical form. For confirmed and approved states, a verified sales manager without configuration permission issues/accepts Oven, replaces it with Windows quantity 10, accepts and confirms delivery. The final financial snapshot contains Windows, while requiredAddOnSnapshots still contains Oven and the original capture/form/items are byte-for-byte unchanged. The new detached financial line has no sourceCompanyAddOnId. Configuration reads remain denied to that manager.

This proves existing behavior; it does not establish the desired SEV2-04 policy or claim the jobs executed real work. All data is synthetic convex-test data. No production writes.

### Recommended decision

For SEV2-04, explicitly classify direct/post-service price-offer lines as financial-only detached lines: they do not add/remove execution tasks. Compose mini checklists only from catalog-identifiable authoritative operational selections. Preserve late price changes and frozen historical forms, and show a clear localized staff explanation that revising the quote does not update saved execution requirements. Do not infer catalog matches by name. If catalog-backed operational scope edits are required, approve a separate explicit workflow and late-job policy before implementation.

Alternative: require price editing to also serve as catalog-linked operational scope editing. This needs additional approved product scope: catalog identity on each intended operational change, an explicit financial-only versus scope-change distinction, permission composition, atomic eligible-future capture replacement that retains the saved base revision, and a policy for changes after forms/start/submission. Existing financial corrections must remain available. No such design has been silently implemented.

Founder approval received: direct/post-service quote changes are financial-only for future, active, submitted and approved jobs. They do not change operational selections or tasks, including during an explicit requirements refresh. Runtime implementation below follows this approved boundary.


## Implemented configuration and commercial boundary

companyAddOns.checklistDefinitionId is an optional binding to one active tenant-owned, non-property-scoped add_on definition. No mutable checklist JSON is stored on the commercial catalog. addOnChecklists get/save/bind uses the same verified owner/manager canManageBusinessConfiguration boundary as both existing catalog and checklist management, with operational-configuration subscription guards. Inactive/archived catalog entries reject new changes. Wrong-purpose, foreign, archived, property-scoped and property-condition associations reject. Shared publication validates references, including staged ownership, foreign IDs and job-alias exclusion.

Save pins expectedDefinitionId plus expectedRevisionId. First Save atomically creates and binds an independent definition/revision. Later saves publish a new immutable parented revision. Bind/unbind also checks both guards and audits the change; removal never deletes history or photos. Configuration does not modify catalog updatedAt/public selectionVersion, prices or commercial snapshots.

Existing catalog cards show an optional progressive Cleaning checklist panel, attachment status, preview/create/edit/remove. The shared editor starts with one empty task and the add-on name; there are no fabricated standards or required setup. All existing task policies, instructions, ordering/copies and reference controls remain. Applicability defaults to every existing service/property type and stays hidden/locked in this small UI; narrower API-authored definitions are respected. Opening/canceling does not activate a binding. Stale sessions pin their original association/revision and photo context until deliberate reload, preserving drafts. Restricted/inactive configuration stays read-only.

The existing quote editor has concise EN/ES copy: changes update pricing only, not the job cleaning checklist. No extra confirmation is added. Existing quote permissions, revisions, acceptance, delivery confirmation, prices, invoices and payments are unchanged. No divergence indicator is fabricated: detached financial lines have no reliable operational IDs. Catalog-linked operational selections are NOT described as financial-only.

## Composition, quantities and provenance

The base resolution order remains property → company → system. composeAddOnRequirements supplements it from acceptedProposalAddOnSnapshots, otherwise requiredAddOnSnapshots. It never reads customerPricingSnapshot, offers, financial names/quantities/prices or guesses catalog matches. Only valid same-tenant sourceCompanyAddOnId lines contribute. Detached/custom historical representations keep their existing behavior without inferred tasks. Unconfigured/inactive/archived/inapplicable/invalid current bindings contribute no mini tasks to new captures; foreign/missing selected catalog ownership fails closed.

There is one task set per distinct selected operational line, not per unit. Proposal line identity is sourceProposalLineItemId; request identity is the persisted request snapshotId. Duplicate line identities reject. Namespaced keys use addon:encodeURIComponent(lineKey):originalKey for sections and tasks. This isolates identical labels, shared definitions and independently copied keys. Base ordering precedes authoritative selected-line ordering, with internal mini order preserved. Ten windows produce one checklist carrying frozen quantity 10, not ten cloned sets. Completion does not prove per-unit inspection.

Frozen sections carry operational addOn lineKey/name/quantity/unitLabel only. Prices and catalog/definition IDs do not enter worker bodies. Private snapshots retain baseRevisionId and ordered addOnRevisions section/revision provenance. Composed captures use the existing content-addressed requirement body, preserving the exclusive body-versus-base-revision snapshot contract. Shared captures omit private addOnRevisions/baseRevisionId. Current preview returns a separate section→revision referenceRevisions map for authorized photo reads; saved/worker reads remain job/form contextual.

## Capture and actual mutation paths

- Direct/accepted-proposal jobs already establish accepted snapshots before canonical creation; the resolver composes at that capture boundary.
- New client-request scheduling prospectively preserves sourceCompanyAddOnId in requiredAddOnSnapshots instead of discarding it. A resolved accepted proposal also establishes accepted operational snapshots before capture and takes precedence over request selections. This does not change existing offer/proposal pricing calculations. Historical detached jobs are never backfilled.
- Quick owner jobs currently have no catalog-linked operational add-on input. Their direct quote is created after initial capture and remains financial-only. Walkthrough/proposal selection flows preserve catalog identity through accepted proposal snapshots; service agreements remain commercial copies, not execution engines.
- Recurring generation filters actual every_job/first_job selections before preparing requirements. Prepared bodies are cached per exact selection tuple rather than incorrectly reusing one base-only result for all dates. Stable source-line IDs allow identical content to reuse bodies. First-job dates/retries remain intact.
- Calendar/red-flag paths have no catalog-selected add-on input and retain base execution. Shared jobs transfer frozen operational content rather than resolve foreign private catalogs.
- The mutation inventory found no existing job-level catalog-linked add/remove/quantity replacement: jobs.update does not accept these snapshot fields, and only insertion/sharing sets them. Schedule changes affect future generated jobs, with existing snapshot immutability restrictions. Financial issue/respond/outside acceptance/delivery confirmation are not operational scope changes, as approved.

Explicit eligible refresh uses the job's persisted operational selections and currently eligible mini revisions. Financial quotes never become its source of truth. Semantic comparison includes operational metadata, policies/references and normalized ordered add-on revision provenance. Reviewed tokens pin base plus add-on revisions. Refresh preserves old captures, audit, concurrency, same-day/activity/form/evidence/shared/subscription guards. No automatic/bulk refresh or post-add-on-edit adoption of a newer base occurs; this package introduces no operational add-on edit hook.

Existing materialized forms and rework return unchanged. Legacy jobs with no capture retain their old materialization path, without inferring mini requirements from today's catalog. An explicitly authorized eligible refresh may produce a new reviewed capture. Existing recurring schedules with catalog-identifiable selections use current bindings for newly generated jobs only.

## Bounds and failure behavior

Per-definition bounds remain unchanged. Aggregate requirements allow at most 200 sections, 2,000 tasks, 100 reference associations and 512 KiB serialized sections; selected operational lines are bounded at 50 (matching existing proposal limits). Content is validated incrementally after each included mini, before further large revision reads, and again at body storage. Catalog/revision caches avoid redundant reads, including shared definitions. Recurring batches prepare content per actual selection combination, not repeatedly per date.

No required task/evidence policy is truncated. Oversized creation/scheduling/refresh rejects with an actionable shorten-checklists error and rolls back the transaction: no partial job, capture or first-job-consumption state. An oversized accepted scope can require authorized configuration simplification before scheduling; acceptance/financial records are not revoked or rewritten. Public request submission and proposal acceptance are unchanged. Atomic multi-date generation rolls the batch back on an invalid combination. Companies without configured mini checklists retain the existing valid base behavior.

## Worker, references, review and partners

Canonical forms/items store frozen operational addOn context and reference IDs. There is no second form/start/submission state. Cleaning and maintenance show localized add-on headings and captured quantity alongside the existing keyed groups. Owner review distinguishes add-on rows; saved/current previews display composed sections. Instructions, optional/required completion, task photos, notes, attribution, collaboration, progress and rework stay canonical. Mini sections do not propagate property-condition flags, so base filtering cannot suppress them.

Fast Mode remains one tap for an eligible keyed section, without reference viewing or add-on acknowledgment. It does not add photo evidence. Submission independently enforces required add-on photos, including optional-completion tasks. Financial changes do not rewrite prior completion, notes, reference associations or evidence.

Configuration photos retain SEV2-03 exact authorized revision membership; uploader-only staged previews work while drafting. A composed current preview uses each base/mini section's own revision context. Saved jobs and worker forms use their existing membership/assignment contexts. No broad asset lookup or permission expansion is added. Existing immutable storage, conservative retention and bearer-URL/metadata-validation limitations remain unchanged.

Partner/onward transfer reuses recipient-owned frozen bodies and job-scoped reference aliases. Source catalog/definition/revision pointers and unrelated assets are not exposed. Accepted-share and effective assignment/team guards remain. Source edits, removal/archive/reset and financial changes cannot mutate recipient requirements. Operational names/quantities and stable execution keys are intentionally included; commercial prices are not.

## Validation and evidence

Real registered handlers with convex-test cover configuration permissions/tenant/purpose/archive/subscription/CAS, explicit save/remove, commercial selection-version preservation, base fallback combinations, selected/unselected/unconfigured/detached lines, line identities/quantities, aggregate failure, immutable revisions, refresh/financial exclusion, actual accepted-proposal owner creation and client scheduling, recurring first/every-job capture, reference publication/revision reads, recipient/onward aliases, Fast Mode isolation and required evidence.

The founder-boundary cases configure real Oven and Windows mini checklists. Revised accepted Windows ×10 financial quotes leave Oven requirements, original forms, completion, notes and evidence unchanged in confirmed/approved states. Approved invoice readiness retains the correct 13,000-cent financial total. A new catalog-selected Windows job gets Windows tasks. Sales-only managers remain denied configuration. Existing commercial pricing/proposal/agreement/invoice/payment suites remain enabled.

Actual frontend component tests cover EN/ES create/cancel/explicit save, stale draft/expected revision preservation, guarded confirmed removal and restricted reads. Browser command: node scripts/verify-addon-checklists.mjs. Four EN/ES × 375/1280 actual-component journeys cover unconfigured catalog, cancel without activation, publish/reference upload, edit with revision membership, saved multiple add-ons, historical capture after catalog change, composed current preview, unified worker execution, one-tap mini Fast Mode with missing required evidence, optional reference viewer/Escape and horizontal overflow. Screenshots/results use the delivery browser folder. They use local synthetic auth/Convex/PNG fixtures, not production/deployed backend tests. Authorization/captures use independent real-handler tests. No production writes.

Local validation passed: full suite 3,464 tests across 309 passing files, with one existing skipped file/test; final affected seven-file rerun 131/131, then four-file final projection/UI rerun 31/31, plus final add-on suite 17/17 including stale review identity and private worker projection (overlapping coverage); release frontend/backend typechecks; non-deploying production frontend build and 24-document prerender; working/staged diff checks; four browser cases and 32 screenshots, no runtime errors, external requests or overflow. Existing missing-installed-TypeScript-source-map and expected error-boundary diagnostics did not fail the full suite. Fresh remote CI/Vercel links/results are recorded in the draft PR/delivery. Non-deploying validation uses npm run build:frontend, never the root deploy-capable build. Generated declarations use installed official offline Convex templates; no backend push occurred during codegen.

## Release, limitations and SEV2-05

Backend deployment is required after merge before the new frontend: optional catalog/form/section/snapshot fields and addOnChecklists API. Existing rows remain valid; no destructive migration or historical backfill. No manual deployment was performed. Missing historical catalog identities remain unresolved. API-authored narrower applicability remains respected. Financial/custom quote lines never gain inferred tasks.

Deferred founder-approved enhancement: explicit authorized catalog-linked operational scope changes. Future work must cover scheduled/active/completed jobs, incremental tasks, preserved completion/evidence, worker notification/acknowledgment, separate commercial/client approval, shared restrictions and audit. That workflow is not implied to exist here.

SEV2-05 should reuse composeAddOnRequirements/prepareJobRequirements, durable operational identities, aggregate limits, immutable body/capture and explicit refresh for residential recurrence. Keep billing cadence separate from execution applicability and preserve the approved financial-only boundary, editor/publication, contextual photos and partner rules. No SEV2-05 implementation is included.
