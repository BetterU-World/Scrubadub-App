# SEV2-02B — property checklist experience and scheduled requirements

Baseline: remote main `a3a8f24b1e4941418c802aeceb3c3c37726348e6`, verified merge of PR #368 and reviewed commit `d58107cf00188363b8d135b2aa57e407102eeb31`. This package completes the property and individual future-job experience on the SEV2-02A foundation. No production data changes, migration, manual deployment or SEV2-03 implementation.

## Property workflow and navigation

Owners and appropriately delegated managers open an existing property and select **Cleaning standards**. The tab uses existing property layout/navigation and requires business-configuration authority. It shows one service context at a time, the actual effective source/name, a read-only preview, and Customize/Edit/Reset actions. No creation/onboarding step is added.

`propertyStandards.services` returns standard/deep clean, turnover for vacation rentals, and other existing service types actually used by that property's jobs or explicit bindings. Six indexed existence lookups and at most seven bindings bound the query; invalid excess bindings reject. The UI does not display the entire service/property cross product or expand the service taxonomy. Other specialized services become visible when used for that property. No scheduling behavior changes.

A configuration-only manager does not automatically have general property directory/details permission. Those permissions are preserved. **Company → Cleaning standards** (also in owner Settings) opens `/owner/settings/property-standards`, a minimal paginated property selector using `propertyStandards.listProperties`. It returns only owned property IDs, names and active status, up to 50 requested rows and a server-enforced 512 KiB read-page budget; the UI requests 20 rows and supports Load more. It exposes no contacts, clients, finances or general property operations. Workers and managers without configuration authority see neither route nor controls; the server enforces the same capability. Existing property/client APIs are unchanged.

## Effective preview, save and cancel

`PropertyStandardsPanel` consumes the actual resolved checklist, including safe fallback for archived/unavailable/incompatible overrides. It labels SCRUB default, company default or property customization accurately. `ChecklistPreview` renders ordered sections/tasks, instructions and independent completion/photo/note policies; property-condition sections are filtered by the relevant condition flag. User-authored names/content are not automatically translated. Existing system-template wording conventions are retained.

Opening a preview or builder is read-only. The older `customize` endpoint activates immediately and remains available for existing callers, but the new UI deliberately does not call it on open. `propertyStandards.save` is the explicit transactional save/activation boundary:

- The effective query supplies an opaque expected version covering the current property type/active state, binding, effective revision/content and inherited standard. Opening captures that version together with the draft.
- Save revalidates verified session, configuration authority, subscription, tenant/property state, expected version and exact execution/service/property applicability.
- First save validates against the actual effective parent, creates an independent copy with fresh keys and exact company revision or system digest provenance, then binds it in the same transaction. It can deliberately activate an unchanged copy without forcing an artificial edit.
- Editing a valid property override uses the existing versioned publication implementation, extracted into shared `publishChecklistRevision`; the ordinary company mutation retains its original auth/subscription gate. This is not a second builder/revision engine.
- Concurrent/stale saves reject instead of creating competing copies or silently moving the expected parent. Source-company/other-property content remains unchanged.

The existing `ChecklistEditor` supplies section/task creation, reordering, moving, instructions and independent policies. Optional props lock applicability, allow an initial unchanged activation, and disable publication during workspace restriction; company-library defaults retain their existing behavior. Property and service context remain visible. The UI exposes no editable purpose/applicability controls that could detach the intended context; the backend still validates it.

Cancel closes an unchanged draft without writes. A modified draft requires explicit discard confirmation. Browser unload and ordinary links retain the existing unsaved guard; property/service navigation is disabled while editing so a tab click cannot discard a draft. Conflict errors preserve draft and original expected version; the user can inspect the latest content read-only, cancel reload, or confirm discarding the draft to reload. Archived property state prevents publication/reloading as an editable active standard. No automatic merge.

## Reset and scheduled-job impact

Reset previews the actual inherited company/SCRUB name and explains that the binding is removed, the independent checklist remains in history, and existing saved job requirements do not change. New UI calls provide both the expected definition and the new optional expected version; stale changes to the property or inherited standard require review again. Historical definitions/revisions/forms are never deleted. The existing reset contract remains compatible for older callers.

Save/reset feedback explains: new jobs use the effective standards; already scheduled jobs retain saved requirements unless deliberately updated. A link opens the existing Jobs route without promising counts, universal eligibility or bulk updates. Company library/default helper copy was updated to distinguish creation-time captures from the compatible older-job first-form path. Property copies remain excluded from the ordinary company library/default candidates by existing scoped queries.

## Scheduled job requirements and individual update

`JobRequirementsPanel` is embedded in owner and manager job detail pages for scheduled/confirmed jobs with configuration authority. Existing job-detail visibility restrictions still apply: managers without all-job visibility remain limited to their authorized assigned work. Completed/submitted/rework details keep the existing execution review instead of a duplicate history interface.

`jobRequirements.get` supplies actual captured sections, source and capture time; the UI does not substitute current defaults or display technical identifiers. Text explains scheduling/explicit-update capture and its stability. Legacy jobs without capture are explicitly distinguished: an existing form remains authoritative; otherwise the compatible first-form selection path applies unless an eligible deliberate update captures requirements now. No historical provenance is invented.

`jobRequirements.previewRefresh` uses the same extracted eligibility function as the mutation, returning a localized reason code or the current applicable content/source/name, a semantic same/different indicator and an opaque comparison version. The minute argument makes an open screen refresh its server-side date check; the server uses its own time, not a trusted client clock. No exact task-level diff is claimed. Comparison normalizes object field order, so unchanged database round trips do not falsely appear newer; stored snapshot/body identity hashing is unchanged.

Review current standard displays the currently applicable source/name and optional full checklist beside the saved requirements. A confirmation explains replacement and retained history. The client pins the saved snapshot and applicable version, generates a request ID, locks duplicate submissions, and calls the existing refresh operation. New optional `expectedApplicableVersion` rejects an intervening standard change; existing callers remain compatible. Eligibility and expected capture are rechecked transactionally. Success displays newly saved reactive requirements; a rejected/stale/uncertain result asks the user to inspect saved/current information before retrying, without claiming an unconfirmed write never happened.

All SEV2-02A restrictions remain: later company-local date only, scheduled/confirmed, no arrival/start/execution admission/pause/history/submission/rework/inventory activity, and no form/inspection/red-flag evidence. Same-day jobs and recipient shared copies cannot refresh. Both configuration and schedule capability plus the existing subscription gate remain required. No schedules, assignments, prices, historic captures or materialized items are rewritten. No automatic/bulk refresh.

Shared recipients can preview their own authorized operational payload/source/time, never the originating private library. Preview eligibility returns `shared` without resolving an originating property or offering recipient substitution. Propertyless jobs show the actual capture; no property link/association is invented. Legacy owner self-execution remains unchanged as documented in SEV2-02A.

## Backend changes and limits

Additive UI-supporting functions live in the existing `propertyStandards` and `jobRequirements` modules. Existing `effective` returns extra version, fallback, active-state and condition metadata; reset/refresh receive optional expected-review tokens. The old immediate customize contract remains unchanged. `resolveExecutionRequirements` has an internal ignore-property option solely for owned inherited preview; the property-condition resolver is typed for read-only query contexts as well as mutations.

One new jobs index `(companyId, propertyId, type)` supports bounded service discovery. No populated document schema fields, new tables or migrations are introduced. Existing 200-section/2,000-task/512 KiB content bounds, immutable references, canonical materialization, tenant and shared-job boundaries remain. New public functions have args/returns validators and verified session/capability checks. No general directory/property/client/job authorization is widened. Dynamic generated contracts already derive existing-module exports/schema types; no generated files needed manual editing or regeneration.

## Validation and limitations

Automated local backend integration tests use synthetic `convex-test` data, real handlers and verified session fixtures. Frontend tests render actual panels/editor and cover source display, read-only open/cancel, activation, independent edits, save/reopen, reset, conflicts/reload/discard, shared/legacy previews, update eligibility and stale confirmation, delegated capabilities and English/Spanish content. Existing source-exclusion, snapshots, history/rework, Fast Mode, required evidence, inventory, assignment, subscription, calendar/commercial/proposal and navigation suites remain gates.

`node scripts/verify-property-standards.mjs` exercises actual property/editor/job components in local Chrome with synthetic Convex/auth fixtures and external requests blocked, in English/Spanish at 375px/1280px. It covers preview, edit/add/save/reopen, unchanged source, reset, saved job requirements, successful update and stale eligibility. The existing `verify-checklist-library.mjs` separately verifies library/editor and mixed-evidence/system Fast Mode interactions. Representative screenshots and results are retained under the task's `sev2-02b-browser` and library-regression artifact folders. These are component browser journeys plus separate backend integration tests, not a live deployed-backend end-to-end claim.

Run focused suites, both typechecks, non-deploying `npm run build:frontend` and diff checks. Existing chunk-size advisory remains. No live production write, deployment or new task-reference-photo flow was validated. Remote CI/Vercel outcomes are recorded in the draft PR after publication.

Local completion evidence: 19 focused files / 416 tests passed; both frontend/backend typechecks passed; frontend production build and 24-document prerender passed; both browser harnesses passed all four English/Spanish mobile/desktop cases with no runtime failures, external requests or horizontal overflow. Property/job journey captured 24 screenshots, and existing library/worker regression captured 36. Staged diff checks are a publication gate. These results do not claim live deployed-backend testing.

Full-CI compatibility follow-up: the existing shared-work SSR affordance fixture now supplies the actual requirements/eligibility and i18n mock shapes instead of its generic array fallback. It additionally verifies that receiving owners see shared requirements but no refresh action. The shared-work/property/worker frontend regression run passed 3 files / 69 tests (overlapping the focused set); production behavior was unchanged by this fixture correction.

Limits are deliberate: service choices follow primary/property-used contexts; the configuration-only selector is paginated rather than a new global search tool; saved requirements appear on scheduled/confirmed job details rather than replacing completed execution review; recipient/same-day refresh remains unsupported. Existing legacy owner self-execution policy is unchanged. No founder decision blocks these bounded workflows.

## SEV2-02 completion and SEV2-03 starting point

SEV2-02A established backend capture/transfer/refresh integrity; SEV2-02B supplies optional property customization and individual scheduled-job management. Completion here refers to the implemented/reviewable package and its validation, not a claim that the draft PR was merged or deployed.

SEV2-03 task reference photos should start at `ChecklistEditor`, `checklistDefinitionModel`/validation, the shared publication helper, immutable capture/reference/transfer logic and `ChecklistPreview`. Design tenant-authorized reference-asset issuance/lifecycle and frozen revision ownership deliberately. Keep task reference images distinct from performed-work photo evidence and `photoRequired` submission enforcement. Preserve independent-copy provenance, existing captures, sanitized partner payloads, worker permissions and one-tap Fast Mode. No SEV2-03 implementation has begun.
