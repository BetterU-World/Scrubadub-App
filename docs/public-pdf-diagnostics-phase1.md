# Public PDF compatibility V2: Phase 1

This change adds diagnostics and native validation. It retains `static-pdf-v1`, `qpdf-12.4.2`, every blocked feature and filter rule, explicit owner approval, exact storage-version authorization, replacement/revocation behavior, and saved site configurations. It does not sanitize, alter, publish or reinspect existing documents.

## Founder diagnostic blocker

Read-only metadata verified the requested Welcome Packet: 4,801,836 bytes, the December 2 approximately 7:49 PM Eastern inspection, and the exact current immutable storage-version match. The inspection is rejected, has no retained reason, and has no public approval. Its specific rejection cause remains unknown.

The supported private-download route requires an authorized founder staff session. The inspection worker's single-use claim is already consumed. No narrowly scoped diagnostic retrieval bridge is available in this session. Retrieving the bytes would require extracting session credentials, creating a public storage URL, or changing production inspection state. That portion was stopped. No customer PDF bytes were retrieved, retained or logged; no production designation, inspection result, approval, document or website configuration was changed. A future approved retrieval mechanism must authorize only this immutable version, deliver directly to a disposable deny-all guest, and retain only bounded codes and numbers.

## Diagnostic contract and classifications

Optional `diagnostics` on inspection records and worker responses contains protocol `version: 1`, an enumerated stage, an optional enumerated reason and bounded safe-integer measurements. Only these fields are accepted. No parser text, document text, PDF keys/values, embedded URLs, credentials or private identifiers enter this envelope. Existing inspection IDs/nonces provide lifecycle correlation without introducing another public identifier. Owner queries expose only the safe reason; anonymous site/download responses expose no diagnostics.

| Reason | Outcome and interpretation |
| --- | --- |
| PASSWORD_PROTECTED | rejected: encryption/password prevents supported inspection |
| ACTIVE_CONTENT | rejected: a prohibited action/script rule matched |
| EMBEDDED_FILES | rejected: attachment/associated-file rule matched |
| UNSAFE_REFERENCE | rejected: a prohibited file/reference rule matched; this does not establish maliciousness |
| UNSUPPORTED_FORM | rejected: form functionality remains unsupported |
| UNSUPPORTED_FEATURE | rejected: another prohibited feature/filter or conservative parser warning |
| MALFORMED_PDF | rejected: invalid header/trailer, structural check, root/stream structure, or duplicate JSON keys |
| DOCUMENT_LIMIT | rejected: deterministic input/output/object/node/parser budget exceeded |
| CHECK_TIMEOUT | unavailable: execution allowance or inspection lease elapsed |
| CHECK_UNAVAILABLE | unavailable: transport, configuration, unknown process failure, memory exhaustion, unsupported parser envelope, or invalid worker result |
| VERSION_CHANGED | unavailable: canonical file/designation is no longer current when a worker result finishes |
| LEGACY_REJECTION | display-only fallback: historical rejection has no retained reason; never fabricated into stored diagnostics |

Stages: input, structure, objects, features, transfer, worker, version, lease. Measurements cap duration at 60,000 ms, input at 15 MiB, output at 24 MiB, object count at 12,001 and node count at 120,001. Boundary counts indicate exceeded budgets rather than storing unbounded totals. Reports identify the first encountered blocking rule, not every incompatible feature. Parent action/link/annotation rules may stop inspection before nested link details; these conservatively report UNSUPPORTED_FEATURE.

Inner timeout/CPU exhaustion now returns unavailable rather than permanently rejecting a file. Known memory failures and unknown killed processes are unavailable. Output/file-size and explicit graph/parser budgets remain rejected. QPDF warnings remain rejected under the existing conservative policy. Fixed QPDF error signatures are interpreted only inside the guest and never emitted. Unknown/invalid contracts fail closed. Existing two attempts per version, ten launches/company/hour, 250/day, three concurrent checks and two-minute leases remain unchanged. Legacy rejected versions stay cached; this phase adds no reinspection affordance.

Nesting/container detection uses the fixed limit markers from the [pinned QPDF parser source](https://github.com/qpdf/qpdf/blob/v12.4.2/libqpdf/QPDFParser.cc). Parser error-count limits still describe malformed parsing; they are not automatically treated as complexity limits. Native fixtures verify the actual markers rather than guessing from generic prose.

EN/ES owner explanations distinguish unsupported functionality from maliciousness, preserve the private original, offer reason-specific next steps, and explain unknown legacy results honestly. The existing loading, selection, acknowledgment, approval and site-save workflow is preserved.

## Validation and fixture scope

See [fixture provenance and inventory](../scripts/fixtures/pdf-inspection/README.md). The initial 29 exact-policy assertions passed in a nonpersistent, deny-all production-equivalent dependency guest with QPDF 12.4.2 and Linux timeout/prlimit (guest Python 3.14.10); two additional native cases cover the parser nesting/container budgets. Guests contain only fictional fixture bytes and are stopped after testing. The reproducible CI environment separately pins Python 3.12.8; hosted CI must validate all 31 cases before release.

The native job fails on missing dependencies and gates the existing `check` job. The portable native test may still skip on an unequipped local machine, but cannot skip in the required native job because dependencies are installed and verified first. Regression coverage includes owner/tenant boundaries, legacy contracts/records, invalid results, approval/publication/download/replacement/revocation, leases and EN/ES reason keys. Local and hosted results are recorded in the draft PR.

## Deployment ordering and rollback

No deployment is authorized by this PR. A future approved release needs an additive Convex schema/functions deployment and the matching Vercel frontend/worker deployment. No data migration, policy bump, dependency snapshot reprovisioning, credential change, environment change or customer reapproval is required.

Deploy the additive backend first, then the matching worker/UI. New backend accepts old status-only workers without inventing historical reasons; old backend consumes the unchanged status/policy/inspector fields from a new worker. New UI tolerates missing reason. New worker and guest policy ship together and require their diagnostic envelope. Existing approvals remain valid through both directions.

For rollback, restore frontend/worker while retaining the additive optional backend schema. Do not restore a strict old schema while records contain diagnostics: it would require an independently approved cleanup migration. Do not reset inspections or clear designation/approval keys. Let in-flight leases settle; existing suspension controls remain the containment mechanism. No limits increase is part of this release.

## Remaining work and Phase 2

The founder's actual rejection remains unknown until safely scoped retrieval is available. Native fixture success does not replace a live hosted end-to-end smoke test. A later approved nonproduction workflow must verify synthetic upload, actual claim/worker/guest, reason persistence, owner acknowledgment, approval, public hash match and revocation; do not use customer documents or alter founder settings.

Before semantic relaxation, collect representative fictional exports from actual tools and separately review inert annotations/hyperlinks, internal navigation, forms, signatures and external references. Specify rule semantics and adversarial cases, preserve tenant/version authorization and deny-all execution, and decide explicitly whether a future policy identity and controlled reinspection are required. Do not infer safety or relax policy from this diagnostic-only corpus. Automatic sanitization and interactive forms require separate design and approval.
