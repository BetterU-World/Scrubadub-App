# Sales Experience V2 — Phase 03A

Branch: `codex/sales-experience-v2-phase03a`. Base: `8c18fb4bc9df357cba9c42ba3fbcccf4b3068ae4`, reconfirmed as current GitHub main before implementation. Draft PR and exact final head are recorded in the delivery response. No deployment, environment change, production write or merge is authorized or performed.

## Outcome

Owners and sales-authorized managers can start at `/proposals/new` without creating a record. Dashboard and Requests expose Create Proposal and Proposals independently of estimates/walkthroughs and the estimate release flag. `/proposals` provides paginated draft/issued/accepted/declined/archived views and title search. `/proposals/:id` resumes canonical drafts; existing request-origin proposals retain their original editing/delivery workflow. Associated independent drafts link back to the dedicated workspace from Requests and the documents hub.

The shared editor supports incomplete title/contact/location/scope, service classification/frequency, supported monthly/one-time prices, catalog/custom extras, notes and gated document settings. Blank prices remain absent; explicit zero stays zero. Extra-line changes must be applied locally before proposal Save/Preview. Private preview uses the existing renderer without writing or publishing. EN/ES copy, responsive sections, wrapping entry actions, 44px controls, safe-area padding and existing accessible DialogShell are reused.

## Canonical schema and APIs

- `proposals.clientRequestId` and `clientName` become optional. No historical records or issued-content validators are rewritten.
- Optional `propertyId`, `serviceType`, `preliminaryEmail`, `preliminaryPhone`, `archivedAt`, `restoredAt`; additive `sourceKind: independent` permanently identifies these drafts in 03A, including after association.
- New compound index `by_companyId_status_archivedAt_updatedAt` and title search index scoped by company/status/archive timestamp. Existing indexes remain intact. Lists and selectors cap requests at 25 records/page; filtered pages can be empty with more pages available.
- `proposalWorkspaceOperations` stores only company/actor/key, proposal ID and committed revision. Its compound index supplies creation and update recovery. It stores no proposal content and is not a parallel draft entity. The established operation-key/reviewed-revision contract is reused; durable per-operation metadata additionally preserves the *original* result after later operations, where a single last-operation field would be insufficient.
- `proposalWorkspace`: `access`, `get`, `list`, `options`, `preview`, `save`, `associate`, `archive`, with args/return validators. Offline API declaration update only; no codegen deployment.

## Persistence and recovery

Save creates/updates only a canonical proposal plus operation metadata. Existing-record operations require the reviewed revision. Every workspace write uses `max(now, previous.updatedAt + 1)`, including association/archive/restore. An indexed actor/company-scoped key recovers its original proposal/revision before checking a later revision. Stale operations return conflict without partial writes; invalid associations roll back atomically.

The client retains the exact submitted operation across uncertain responses, while retaining subsequent local edits. Recovery never adopts newer canonical revisions. An explicit Keep my entries action is available only when the recovered revision still matches the current unarchived private draft; a subsequent Save uses a fresh key. An explicit Use saved version action discards retained entries. There is no offline persistence claim for unsaved content.

## Association and permissions

Existing customer/property/request selection exposes only bounded, sales-relevant labels and reference IDs; property access instructions and private notes are absent. Server checks cover current sales permission, company ownership, active customer/property selection, request/property/customer consistency, service/property classification and reviewed proposal revision. Changing service classification cannot bypass an already-associated property constraint.

Association never replaces authored contact, address, scope or prices. Differences require explicit acknowledgment. Occupied requests return the existing proposal ID and offer Open/cancel without merging or reparenting identities. No request is manufactured. New customer/property creation is explicit and requires `canManageClients`; existing CRM creation/audit behavior and property subscription checks are retained. No invitation, portal grant or customer notification is created. Reopening the association dialog resets to selection of the saved records rather than repeating creation; cancelling an occupied-request association preserves unsaved proposal entries.

## Privacy, lifecycle and compatibility

Independent origin is blocked server-side in legacy editing/import, issuing, email preparation, owner decisions, token reads/responses and downstream accepted-proposal consumers. Customer projections exclude it independently of status. Request association does not remove this boundary. Archive/restore is limited to independent drafts without pending delivery or an active issue.

Legacy request-origin issuance, delivery attempts, unknown-email settlement, token expiry/withdrawal and immutable issue snapshots remain supported. Optional request reads in the saved projection/documents hub are guarded. The request editor and independent workspace share form serialization; the catalog picker keeps its error boundary. Existing pricing helpers, line IDs, immutable estimate approvals and reconciliation are reused unchanged. No private walkthrough observations/photos/captions/access notes are imported.

03B owns connected import orchestration, readiness/delivery, draft PDF decisions and secure share links. Phase 04 owns complete recurring propagation before per-service export/issuance can be unlocked. Customer-facing walkthrough photos remain deferred. No new pricing engine, delivery mechanism or public token endpoint was introduced.

## Validation and limits

Focused tests cover incomplete/zero-price saving, no incidental records, canonical identity, concurrent creation, original-result recovery after subsequent writes, rapid monotonic revisions, stale atomic rejection, explicit association/creation/conflicts, foreign and revoked access, sales-only projections/permissions, archive/search, authenticated customer invisibility, token/issuance rejection and mixed supported-period preservation. EN/ES component tests cover blank entry/private preview, clean language and retained-entry recovery without silent rebase. Existing issued-proposal, add-on, estimate-selection, accepted-propagation, provenance, catalog and walkthrough-entry regressions are included.

Local checks: project-local Sharp preflight, both typechecks, frontend build/prerender and focused tests. An old source-location assertion was updated for shared serialization and its affected suites passed afterward. Final GitHub CI results and exact head are reported with the PR; the broad suite is reserved for CI. Existing build chunk-size warning remains nonfatal.

No authenticated deployment/browser or physical-device QA is claimed. Virtual keyboard, nonzero safe areas, actual mobile overflow, live dialog focus restoration and deployed query/index behavior require the consolidated 03B release QA. Component checks do not substitute for that certification.

## Release and compatible rollback

Automatic deployment is disabled for both 03A and 03B branches using the established Vercel branch configuration. CI permits 03A as a future stacked base. Keep this PR draft/unmerged; the broad Smart Estimates flag is not release isolation.

After separately authorized 03B release QA, deploy the compatible additive backend/schema/indexes first and matching frontend second. Once independent proposals or receipts exist, retain the optional-field schema, independent-origin lifecycle guards and recovery/read APIs on rollback. Reverting to a backend that requires request/customer fields is incompatible. Never delete drafts, operation receipts, issues or Phase 02 private-media support as rollback cleanup.

Minimal consolidated QA after 03B authorization:

1. Owner and sales-only manager: blank entry, incomplete/email-free Save, reload/resume, extras, explicit association, archive/restore, and historical request workflow.
2. Lost committed response plus retained edits; concurrent stale Save/association and occupied-request conflict; verify identities/counts and no unintended records or notifications.
3. Foreign/revoked access, customer portal invisibility, direct independent issuance/token rejection, historical snapshots/delivery and estimate-managed line preservation.
4. EN/ES desktop and narrow physical mobile: scrolling, keyboard/safe areas, 44px targets, dialog focus and clean product copy; verify 03B's separately implemented publication controls.
