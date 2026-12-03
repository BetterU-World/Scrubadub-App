# Public PDF Compatibility V2 — Phase 2 implementation

This focused change preserves the released `static-pdf-v1` policy and adds `business-pdf-v2`, both explicitly paired with inspector `qpdf-12.4.2`. It adds context-aware validation and owner-triggered reinspection of canonical bytes. It does not sanitize, rewrite, flatten or publish documents. The founder Welcome Packet has not been retrieved or changed; its actual rejection cause remains unknown.

**Rollout is disabled by default.** Only the exact Convex environment value `MICROSITE_PDF_ENABLE_V2=true` enables new V2 checks and new V2 approvals. This task does not deploy, merge or activate it. The existing larger-file admission flag is separate and unchanged.

## Supported and unsupported feature matrix

| Feature | V2 decision and exact boundary |
| --- | --- |
| Static pages/text/graphics | Supported after clean QPDF structural check, valid Catalog/Pages tree, exact page-parent/count checks and bounded object graph. |
| Embedded/subset fonts | Static font resources remain supported; two actual ReportLab exports exercise subset TrueType embeddings. Font correctness/signatures are not certified. |
| HTTPS hyperlinks | Only URI actions reached through Link annotations or outline items. Absolute ASCII HTTPS URL, named hostname, no user information, explicit port absent or 443, at most 2,048 characters. No control/whitespace/backslash, invalid percent escape or percent-encoded control/backslash. IP literals, localhost, `.local` and `.internal` targets are unsupported. DNS and link targets are never fetched or resolved. |
| Email/telephone links | Simple ASCII single-recipient `mailto:local@host` without headers/query/fragment/encoding; `tel:` digits with optional initial `+`, parentheses, dots and hyphens (3–32 characters after scheme). Extensions and extra parameters are deferred. |
| Internal navigation | Explicit GoTo or Dest to a page in the validated page tree; XYZ/Fit/FitH/FitV/FitR/FitB/FitBH/FitBV with exact parameter count and finite values. Legacy Catalog Dests and Names/Dests trees supported; duplicate, absent, dangling, cyclic or over-depth destinations fail closed. |
| Bookmarks | Linked outline trees with matching Parent/Prev/Next/First/Last structure, bounded depth, safe Dest/GoTo/URI and no action chains. `/Next` in an outline is navigation, not an action chain. |
| Inert annotations | Static allowlist: Link, Text, Highlight, Underline, StrikeOut, Squiggly, FreeText, Ink, Line, Square, Circle, Polygon, PolyLine, Stamp, Caret and Popup, within the reviewed key/structure subset. Native positives specifically cover basic notes/highlights/links. Rich text (`RC`/`DS`), unknown fields/subtypes, annotation actions outside Link, and orphan annotations are deferred. A popup must also appear in the page annotation list. |
| Streams and images | Flate, JPEG/DCT, ASCIIHex, ASCII85, LZW and RunLength; at most two stream filters and unchanged generalized-decoding/output guards. JPEG-heavy, vector and combined-filter fixtures included. CCITT, JPX and JBIG2 are deferred. |
| Standard export structures | Incremental xref/trailer Prev, QPDF-normalized object structures, static form XObjects/appearance streams and harmless empty page transitions. Nonempty transitions/presentation steps/extensions/prepress features are deferred. |
| Harmless dictionary names | Plain metadata `/A`, `/Next`, `/Prev` and `/JS` are not treated as actions merely because of their names. No Producer-name allowlist exists. Typed/structurally action-bearing dictionaries are checked in context. |
| Active content | JavaScript, Launch, automatic OpenAction/AA, SubmitForm/ImportData, action `/Next` chains, unsupported action types/contexts and executable/interactive media rejected. |
| External/embedded content | Remote GoToR/GoToE, Filespec/EmbeddedFile/associated files, embedded-file name trees, external stream F/FFilter/FDecodeParms, reference XObjects, OPI, alternate image references and external output-intent color profiles rejected. Embedded output profiles must be streams. |
| Forms | AcroForm, Widget and XFA remain unsupported. A printable static form with blank lines is supported. No flattening or conversion is performed. |
| Malformed/ambiguous input | Rejected, including structural parser failures/warnings, duplicate keys, unsupported reference shapes, ambiguous A+Dest and cyclic graphs in semantic roles. Invalid worker envelopes and infrastructure failures remain unavailable. |

These are bounded structural guarantees, not a claim of universal vendor compatibility or immunity to PDF viewer vulnerabilities. Supported classes are defined by semantic rules and exercised by multiple positive/negative cases, not inferred from one synthetic pass. No authorized fictional Canva/Word/Google Docs/Acrobat exports were available; representative exports from those tools remain a corpus gap. See [fixture inventory and provenance](../scripts/fixtures/pdf-inspection/README.md).

## Validator architecture

V1's source and decision rules remain unchanged. The V2 policy composes the same process/header/trailer engine with a different graph validator. The Python source is inserted using a callback so JavaScript replacement metacharacters cannot alter it. QPDF JSON v2 distinguishes references, names and Unicode/binary strings; see [QPDF JSON documentation](https://qpdf.readthedocs.io/en/latest/json.html). The action/destination model follows the [Adobe PDF reference](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/pdfreference1.6.pdf), sections 8.2–8.5.

The validator bounds the complete normalized graph, resolves reference chains with cycle/depth checks, validates the actual page tree, builds a bounded named-destination map, and traverses annotation and outline roles. URI/GoTo dictionaries are accepted only when validated through those roles. All typed action dictionaries, including unreferenced ones, must have an allowed role; known script/launch actions are rejected regardless of reachability. Context-specific checks reject attachments, forms, media and external resources. Names in ordinary metadata are not a context-free blacklist.

No link or file reference is fetched. The guest remains nonpersistent, deny-all, one vCPU, no ports/mounts/credentials. Input 15 MiB, output 24 MiB, 12,000 objects, 120,000 nodes, parser nesting 48, two filters, per-parser 256 MiB/CPU 3 s/timeout 4 s, outer 384 MiB/12 s and guest 35 s remain unchanged. Only bounded diagnostic codes/stages/numbers leave the guest. Known limits remain rejected; timeouts/memory/transport/invalid contracts remain unavailable.

## Version compatibility and private candidate lifecycle

`PDF_POLICY` remains V1. `PDF_POLICY_V2` is additive. Supported policy/inspector pairs are explicit; delivery selects the inspection corresponding to the current approved designation rather than a mutable default constant. Existing V1 keys, URLs, results and approval acknowledgments remain valid. V1 approvals are not rechecked or replaced simply because V2 exists.

Reinspection uses the existing `companyResources` storage ID, with an optional private `publicPdfCandidate` and a separate V2 inspection row keyed by resource/storage/policy/inspector. The V1 row and designation remain intact while V2 runs. Candidate state is never projected publicly. A successful check alone grants no public capability. The owner must acknowledge public access and approve the exact candidate key with explicit V2 identity; only then is that candidate promoted to the public designation. Listing visibility/site publication still requires the normal site-save workflow. Existing approved files cannot be checked under another policy, including by an older V1 client, so an approval is not silently overwritten.

Jobs bind nonce, lease, exact storage, policy/inspector and V2 designation generation. Claim checks identity before fetching bytes, is single-use, and returns matching transfer headers. Result parsing requires the requested identity; V2 requires bounded diagnostics. Finishing V2 also requires matching identity, diagnostics, claim and designation key. A revoked/redesignated stale job cannot grant access. Replacement/archive/revocation clear both designation fields. Hidden/unpublished/suspended/foreign-tenant resources remain inaccessible.

The shared global concurrency (3), daily launches (250), per-company hourly limit (10), two attempts per immutable version **per policy**, two-minute leases and public delivery quota are unchanged. An unavailable V2 run can retry within those limits; a final rejected V2 result is cached for that policy. Prior V1 results are retained for audit. There is no unbounded retry/new-generation reset of attempt counters.

## Owner UX and compatibility during deployment

The owner query adds optional `inspectionPolicy`/`canReinspect`. With the flag off, no reinspection action is offered and direct V2 requests fail without writes. With it on, an eligible rejected V1 entry offers “Check existing PDF with the updated policy”; the text explains no reupload is needed and passing does not publish. Progress and bounded reasons are shown. EN/ES copy identifies V2 and explains supported link patterns without labeling harmless unsupported input malicious or demanding flattening/recreation. Acknowledgment is tied to the exact candidate key.

Old frontend calls remain V1 by omission. A new frontend against an old backend receives no V2 capability. Old workers continue to serve V1 jobs; new workers support both policies. A V2 job presented to an old worker or a worker returning the wrong policy fails unavailable rather than reusing a V1 pass. Old frontends cannot approve a V2 candidate; this is fail-closed, so refresh the owner UI before controlled activation. Public V1 delivery does not depend on the rollout flag. Disabling the flag preserves already approved V2 downloads and permits in-flight work to settle, but prevents new checks and unapproved V2 promotions.

## Validation and evidence

The exact Linux suite contains 117 assertions: original V1 31, V2 document cases 72, graph adversaries nine and encryption/process faults five. It runs in a stopped disposable deny-all dependency guest with QPDF 12.4.2 and Python 3.14.10. Required hosted CI separately verifies Python 3.12.8/Ubuntu 22.04, QPDF checksum/version, real timeout/prlimit and the complete matrix; the existing check job depends on native success. Portable tests are retained. Final full-suite/typecheck/build/browser results and CI links are recorded in the draft PR.

Dedicated lifecycle tests exercise default-off rejection, V1 approved URL preservation with flag off/on, separate V2 audit rows, unchanged storage/site state, explicit approval/save, policy mixing, unknown identities, authenticated transfer identity/replay, tenant/role boundaries, retry/suspension, stale generation, hidden/unpublished/archive/replacement/revocation and rollback flag behavior. Controlled HTTP tests map one native-shaped ID alias to convex-test's table-suffixed ID while retaining the real claim mutation; no production records or documents participate.

Changed areas: shared contract/diagnostics; Convex schema/model/helpers/lifecycle/transfer/replacement/archive; dual-policy worker and new semantic validator; owner field UI/translations; backend/worker/UI contracts; native harness/fixtures/exports/license/provenance; this report. No unrelated local artifacts are included.

## Future deployment ordering and rollback

1. Obtain founder release approval and passing exact-revision CI. Deploy additive Convex schema/functions with V2 unset/false. No migration or backfill is needed; do not change existing inspection/designation/approval records.
2. Deploy matching worker and frontend. Keep existing runtime/OIDC/snapshot/credentials and admission limits. Verify legacy V1 contract/URLs and both policy identities using fictional fixtures only.
3. Obtain separate controlled activation approval before setting `MICROSITE_PDF_ENABLE_V2=true`. The flag is deployment-wide, not tenant-targeted; use a nonproduction deployment for the first controlled test, or explicitly approve the broader production availability window. No automatic checks or publication occur when enabled.
4. For containment, unset the flag. Retain this additive backend/schema and supported V1/V2 delivery logic. Already approved V2 URLs must not be invalidated just because activation stops. A frontend/worker rollback may make V2 management temporarily unavailable but must not roll back the backend to V1-only authorization or a strict old schema. Do not clear records, approval keys or candidate data. Existing suspension controls remain available for a specific security incident.

## Founder smoke-test procedure — separate approval required

First use an approved fictional test owner/site in nonproduction. Select a synthetic PDF rejected under V1, record canonical storage-version identity privately, enable V2 only in the approved environment, and use the new action. Correlate one job/one transfer/one deny-all guest and verify a bounded V2 result without raw parser logs. Confirm the V1 row remains unchanged and no duplicate file exists. Passing must leave the file private. Acknowledge/approve V2, explicitly save a visible resource on the test site, and compare the authorized public download hash to the original fixture. Test hide, unpublish, suspension, revoke, replacement and old-URL denial; verify an approved V1 fixture remains available throughout. Check EN/ES and desktop/mobile UI, then return the flag to the approved state.

Do not use or alter the founder Welcome Packet or production website as an automated fixture. Its real acceptance test requires separately authorized narrow retrieval or an explicit owner-driven reinspection after controlled activation. No cause is inferred from the filename, size, producer or the earlier rejection. Live hosted full-flow testing and actual fictional vendor exports remain required before claiming broad business-document compatibility.
