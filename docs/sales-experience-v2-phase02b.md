# Sales Experience V2 — Phase 02B

Stacked implementation: `codex/sales-experience-v2-phase02b` → `codex/sales-experience-v2-phase02a` (PR #389). Exact reviewed base: `8853894885827fa91b7e7d6ad5cd0b939afcbbca`. The draft PR records its final head and CI run.

Estimate-owned selections persist stable IDs, source/version snapshots, editable flat/per-unit/starting-at pricing, quantities, order and explicit per-service/one-time/monthly basis. Catalog updates never silently reprice saved selections; refreshing is explicit. Request-origin adoption uses source identity, never names. Custom extras require no catalog, customer or proposal. Saving only writes the requested estimate/walkthrough work; linking remains explicit.

The shared calculator preserves all four base strategies, minimums and overrides. It separates periods without frequency multiplication; unresolved amounts show a lower bound and block approval, not private draft Save. A designated first-service one-time extra contributes only to the first-service comparison: $150 base + $15 recurring + $50 initial = $215 first / $165 subsequent. Other one-time charges stay separate.

New immutable version-2 approvals own their selection snapshot and full breakdown. Editing draft pricing invalidates approval by revision. Historical approvals retain their legacy interpretation. Proposal handoff requires explicit preview/confirmation and checks both approved estimate revision and proposal revision. Stable managed mappings preserve manual lines; edited/deleted managed items require explicit restore, adopted estimate values, removal or manual detachment. Concurrent/repeated application reuses identities and returns the existing receipt. One-time/monthly destinations retain existing billing guards. Any per-service base or extra is blocked from export; no recurring conversion is inferred. No send, agreement, job or invoice creation occurs on Save/apply.

Schema delta: optional `smartEstimates.addOnSelections`; optional `smartEstimateRevisions.approvalVersion`, `selectionSnapshot`, `quoteBreakdown`; optional `proposals.estimateManagedLines`, `estimateTransfer`. No new tables, indexes, document rewrites, migrations or dependency changes.

Validation: 146 focused tests across 14 suites passed, covering new pricing/persistence/catalog/recovery/reconciliation behavior plus existing estimate drafts, proposals, immutable issued content, accepted propagation, recurring scheduling and invoice extras. Both TypeScript checks and frontend-only production/prerender build passed. EN/ES component tests cover manual quantity/finalization/order/Save and explicit review/confirm; normal-entry tests plus production-route source audit verify internal banners are removed; the customer-facing tour empty state no longer exposes fixture terminology. Final-head full CI is recorded in the PR. Existing build chunk-size and local TypeScript source-map warnings are nonfatal.

No deployment, environment change or shared QA writes were performed. Authenticated browser/device behavior for these additions remains unverified; no physical-mobile or keyboard claim. The new breakdown is available on mobile and desktop; controls use existing responsive forms and modal focus/scroll behavior. Automatic preview deployment is disabled for this branch, and CI accepts the stacked base branch.

Release prerequisites: retain the draft stack and existing Smart Estimates preview/release controls. They do not isolate unfinished Phase 02 functionality if the broad release flag is enabled; do not promote this stack to main/production ahead of Phase 02C and the consolidated release gate. Private approvals continue to require request association. Unsupported per-service export stays blocked. Phase 02C still owns the approved photo/media workflow and consolidated authenticated validation; proposal-first entry and delivery redesign remain Phase 03.

Founder smoke checklist (after separately authorized QA deployment):

1. Owner and sales-only manager: save a private manual quote with catalog/custom extras, reload, edit/reorder, archive/restore and link while preserving IDs.
2. Check per-service/one-time/monthly buckets, explicit first/subsequent service, pending starting-at lower bounds and disabled approval until finalized; change catalog pricing and confirm old values remain pinned.
3. Preview/apply to an eligible draft proposal twice; retain manual lines. Edit/delete a managed line and reconcile explicitly. Change the proposal after preview and confirm atomic rejection.
4. In EN/ES desktop and narrow mobile shells, inspect controls, breakdown, Save, dialog focus/scroll and error/recovery copy; confirm no internal labels. Recheck retained local edits after committed Save recovery with a fresh operation.
