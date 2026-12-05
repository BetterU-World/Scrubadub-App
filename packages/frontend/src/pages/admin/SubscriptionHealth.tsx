import { useEffect, useRef, useState } from "react";
import { useAction, useQuery } from "convex/react";
import { Link } from "wouter";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { useAuth } from "@/hooks/useAuth";
const D = api.adminSubscriptionHealthData;
type Auth = { userId: Id<"users">; sessionToken: string };
type Report = FunctionReturnType<typeof api.adminSubscriptionHealth.report>;
const date = (at: number | null) =>
  at === null
    ? "Not recorded"
    : new Date(at).toLocaleString("en-US", {
        timeZone: "UTC",
        dateStyle: "medium",
        timeStyle: "short",
      }) + " UTC";
const yes = (value: boolean) => (value ? "Yes" : "No");
const label = (value: string) => value.replace(/_/g, " ");
function Pager({
  previous,
  next,
  disabled,
}: {
  previous?: () => void;
  next?: () => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-3">
      <button
        className="btn-secondary min-h-11"
        disabled={disabled || !previous}
        onClick={previous}
      >
        Previous page
      </button>
      <button
        className="btn-secondary min-h-11"
        disabled={disabled || !next}
        onClick={next}
      >
        Next page
      </button>
    </div>
  );
}
function Procedures() {
  return (
    <aside className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
      <h3 className="font-semibold">Read-only investigation</h3>
      <ul className="mt-2 list-disc space-y-2 pl-5">
        <li>
          Coordinate current provider verification with the company's authorized
          owner through existing billing recovery. Stored diagnostics do not
          authorize a replacement subscription or a trial reset.
        </li>
        <li>
          For uncertain delivery, verify the existing provider outcome before
          any separately approved resend. Do not delete deduplication records or
          replay old events.
        </li>
        <li>
          Work requiring verification has no administrator unlock or backdating
          path. Calendar recovery remains future-focused; do not backfill missed
          historical turnovers.
        </li>
        <li>
          Subscription inactivity does not automatically delete or archive
          company records, assets or connections. Separate privacy/security
          requests require their existing review process. Backup and restore
          readiness is not verified by this screen.
        </li>
      </ul>
    </aside>
  );
}
export function SubscriptionHealth() {
  const { user, sessionToken } = useAuth();
  const allowed = user?.isSuperadmin === true && !!sessionToken;
  const auth = allowed
    ? { userId: user._id, sessionToken: sessionToken! }
    : null;
  const identity = `${user?._id ?? ""}:${sessionToken ?? ""}:${allowed}`,
    current = useRef(identity);
  current.current = identity;
  const run = useAction(api.adminSubscriptionHealth.report);
  const [result, setResult] = useState<{
      identity: string;
      report: Report;
    } | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(false);
  const generation = useRef(0),
    inFlight = useRef(false);
  useEffect(() => {
    generation.current++;
    inFlight.current = false;
    setResult(null);
    setBusy(false);
    setError(false);
    return () => {
      generation.current++;
    };
  }, [identity]);
  const refresh = async () => {
    if (!auth || inFlight.current) return;
    inFlight.current = true;
    const request = ++generation.current;
    setResult(null);
    setBusy(true);
    setError(false);
    try {
      const report = await run(auth);
      if (request === generation.current && identity === current.current)
        setResult({ identity, report });
    } catch {
      if (request === generation.current) setError(true);
    } finally {
      if (request === generation.current) {
        setBusy(false);
        inFlight.current = false;
      }
    }
  };
  if (!auth) return null;
  const report = result?.identity === identity && !busy ? result.report : null;
  const metrics = [
    ["Companies examined", "companiesExamined"],
    ["With subscription/history records", "relevantCompanies"],
    ["Canonical active", "active"],
    ["Canonical trialing", "trialing"],
    ["Verified grace", "grace"],
    ["Canonical restricted", "restricted"],
    ["Complimentary", "complimentary"],
    ["Unresolved", "unresolved"],
    ["Verified canceled raw subscriptions (overlap)", "verifiedCanceledRaw"],
    ["Grace deadline within 24h", "approachingGrace"],
    ["Stored scheduled cancellations (overlap)", "scheduledCancellation"],
    ["Stored expiration within 7d", "expirationWithin7d"],
    [
      "Projected inactive with retained record types",
      "projectedInactiveWithRetainedRecords",
    ],
    ["Strict restrictions currently enforced", "strictRestrictionsNow"],
    ["Current effective writes unavailable", "effectiveWriteUnavailable"],
    ["Identity conflicts", "identityConflicts"],
    ["Evidence/reconciliation concerns", "reconciliationConcerns"],
    ["Checkout records requiring verification", "checkoutReview"],
    ["Checkout records without a company", "checkoutCompanyMissing"],
    ["Notice records requiring review", "noticeReview"],
    ["Failed / retryable notices", "notice:failed"],
    ["Provider-rejected notices", "notice:rejected"],
    ["Unknown notice outcomes", "notice:unknown"],
    ["Missed notice windows", "notice:missed"],
    ["Provider-accepted notices (not delivered)", "notice:accepted"],
    ["Captured reactivation history records", "recordedReactivationHistory"],
    ["Captured recovery notice records", "recordedRecoveryNotices"],
    ["Captured reactivation notice records", "recordedReactivationNotices"],
    [
      "Companies without subscription/history records",
      "withoutSubscriptionRecords",
    ],
    ["Marked QA companies (included)", "markedQa"],
  ];
  return (
    <div className="space-y-5">
      <section className="card space-y-4">
        <h2 className="text-xl font-semibold">Subscription Health</h2>
        <p className="text-sm text-gray-600">
          Canonical access, retained records and captured diagnostics. No live
          Stripe verification, provider writes, email, replay or cleanup occurs
          here. Generate complete totals explicitly; company browsing below is
          paginated.
        </p>
        <button
          className="btn-primary min-h-11"
          disabled={busy}
          onClick={() => void refresh()}
        >
          {busy
            ? "Reading bounded pages…"
            : report
              ? "Refresh health report"
              : "Generate complete health report"}
        </button>
        {busy && (
          <p role="status">
            Reading complete totals. No partial counts are shown.
          </p>
        )}
        {error && (
          <p role="alert" className="text-red-700">
            The report could not be completed. No partial totals are shown.
            Retry or open a company diagnostic.
          </p>
        )}
        {report && (
          <>
            <p className="text-xs text-gray-600">
              Stored facts evaluated from {date(report.asOf)} to{" "}
              {date(report.finishedAt)} · {report.pages} bounded pages. Records
              and deadlines can change during this interval; this is not an
              atomic or live-provider snapshot.
            </p>
            <p className="text-sm font-medium">
              Strict enforcement:{" "}
              {report.mode.enforced ? "ON" : "OFF — shadow projection"} ·
              Reconciliation: {yes(report.mode.reconciliationEnabled)} ·
              Customer notice delivery enabled:{" "}
              {yes(report.mode.noticesEnabled)} · External side effects
              disabled: {yes(report.mode.externalSideEffectsDisabled)}
            </p>
            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {metrics.map(([title, key]) => (
                <div
                  key={key}
                  className="rounded-lg border border-gray-200 p-3"
                >
                  <dt className="text-sm text-gray-600">{title}</dt>
                  <dd className="mt-1 text-2xl font-semibold">
                    {(report.counts[key] ?? 0).toLocaleString("en-US")}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="text-xs text-gray-600">
              Active/trial/grace/restricted/complimentary/unresolved partition
              relevant companies. Other cards overlap or count records, not
              customers. Recovery records are incomplete when capture was
              disabled; zero is not evidence that no recovery occurred. Retained
              presence covers the seven types listed in company diagnostics, not
              a backup inventory or deleted history.
            </p>
          </>
        )}
      </section>
      <HealthCompanies auth={auth} key={identity} />
      <Procedures />
    </div>
  );
}
function HealthCompanies({ auth }: { auth: Auth }) {
  const [cursors, setCursors] = useState<(string | null)[]>([null]),
    [refreshKey, setRefreshKey] = useState(
      () => crypto.getRandomValues(new Uint32Array(1))[0],
    );
  const result = useQuery(D.companies, {
    ...auth,
    cursor: cursors.at(-1)!,
    refreshKey,
  });
  return (
    <section className="card space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">Company subscription diagnostics</h2>
        <button
          className="btn-secondary min-h-11"
          onClick={() => {
            setCursors([null]);
            setRefreshKey((n) => n + 1);
          }}
        >
          Refresh company page
        </button>
      </div>
      <p className="text-xs text-gray-600">
        25 companies per page. No filter/search result or current page is
        represented as a platform-wide total. Use the existing{" "}
        <Link className="underline" href="/admin/companies">
          company directory
        </Link>{" "}
        for search.
      </p>
      {!result ? (
        <p role="status">Loading company page…</p>
      ) : (
        <>
          {!result.page.length && <p>No company records on this page.</p>}
          <div className="space-y-3">
            {result.page.map((row) => (
              <article
                key={row.id}
                className="rounded-lg border border-gray-200 p-3 text-sm"
              >
                <Link
                  className="inline-flex min-h-11 items-center font-semibold text-primary-700 underline"
                  href={`/admin/companies/${row.id}`}
                >
                  {row.name}
                </Link>
                <p>
                  Raw Stripe: {row.rawStatus ?? "unset"} · Canonical:{" "}
                  {row.state} ({row.reason}) · Effective operations:{" "}
                  {row.effectiveAllowsOperations ? "permitted" : "unavailable"}
                </p>
                <p>
                  Evaluated {date(row.measuredAt)} ·{" "}
                  {row.enforced ? "strict" : "shadow"} ·{" "}
                  {row.relevant
                    ? "subscription/history records present"
                    : "no relevant subscription records"}
                </p>
                {row.graceExpiresAt !== null && (
                  <p>Verified grace deadline: {date(row.graceExpiresAt)}</p>
                )}
                {row.scheduledEnd !== null && (
                  <p>
                    Stored scheduled end: {date(row.scheduledEnd)} · identity{" "}
                    {row.identity ?? "unverified"}
                  </p>
                )}
                <p>
                  Retained types observed:{" "}
                  {row.retainedKinds.join(", ") ||
                    "none among the seven checked types; other records may exist"}
                </p>
                {row.concerns.length > 0 && (
                  <p className="text-amber-800">
                    Review: {row.concerns.map(label).join("; ")}
                  </p>
                )}
              </article>
            ))}
          </div>
        </>
      )}
      <Pager
        disabled={!result}
        previous={
          cursors.length > 1
            ? () => setCursors((c) => c.slice(0, -1))
            : undefined
        }
        next={
          result && !result.isDone
            ? () => setCursors((c) => [...c, result.continueCursor])
            : undefined
        }
      />
    </section>
  );
}
export function CompanySubscriptionDiagnostics({
  companyId,
}: {
  companyId: Id<"companies">;
}) {
  const { user, sessionToken } = useAuth();
  const allowed = user?.isSuperadmin === true && !!sessionToken;
  const [refreshKey, setRefreshKey] = useState(
      () => crypto.getRandomValues(new Uint32Array(1))[0],
    ),
    [tab, setTab] = useState("notices");
  const auth = allowed
    ? { userId: user._id, sessionToken: sessionToken! }
    : null;
  const result = useQuery(
    D.diagnostics,
    auth ? { ...auth, companyId, refreshKey } : "skip",
  );
  if (!auth) return null;
  if (result === undefined)
    return (
      <p role="status" className="card">
        Loading subscription diagnostics…
      </p>
    );
  if (result === null) return <p className="card">Company record not found.</p>;
  const h = result.health;
  return (
    <section className="card space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">
          Subscription diagnostics & retained account
        </h2>
        <button
          className="btn-secondary min-h-11"
          onClick={() => setRefreshKey((n) => n + 1)}
        >
          Refresh diagnostics
        </button>
      </div>
      <p className="text-xs text-gray-600">
        Stored records evaluated {date(h.measuredAt)}. This does not perform
        live provider verification. IDs are redacted; credentials, Checkout URLs
        and provider error text are not exposed.
      </p>
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        {[
          ["Raw Stripe status", h.rawStatus ?? "unset"],
          ["Canonical identity", h.identity ?? "not verified"],
          ["Canonical access", `${h.state}: ${h.reason}`],
          [
            "Current enforcement",
            h.enforced ? "Strict" : "Shadow / compatibility",
          ],
          [
            "Effective operation access",
            h.effectiveAllowsOperations ? "permitted" : "unavailable",
          ],
          [
            "Workspace access",
            h.workspaceAccessAllowed
              ? "permitted"
              : "retained routes subject to original authorization",
          ],
          [
            "Customer / subscription reference",
            `${result.customerRef ?? "unset"} / ${result.subscriptionRef ?? "unset"}`,
          ],
          ["Verified grace deadline", date(h.graceExpiresAt)],
          ["Known restriction boundary", date(h.restrictionAt)],
          ["Stored cancellation end", date(h.scheduledEnd)],
          [
            "Prior entitlement established",
            date(result.evidence.entitlementEstablishedAt),
          ],
          [
            "Verified failure episode start",
            date(result.evidence.delinquencyStartedAt),
          ],
          [
            "Canonical event/read watermark",
            date(result.evidence.canonicalWatermarkAt),
          ],
          [
            "Persisted changing reconciliation",
            date(h.recordedReconciliationAt),
          ],
          [
            "Matching notice snapshot",
            result.evidence.noticeSnapshotMatches
              ? date(result.evidence.noticeSnapshotAt)
              : "No matching stored snapshot",
          ],
          ["Stored trial-history marker", result.trial.marker],
          ["Unused-trial marker recorded", date(result.trial.unusedVerifiedAt)],
          ["Standard trial used", date(result.trial.usedAt)],
          ["Prior positive paid evidence", date(result.trial.priorPaidAt)],
          ["Canonical trial end", date(result.trial.canonicalTrialEnd)],
          ["Connect relationship retained", yes(result.connectLinked)],
          [
            "Saved microsite publication",
            result.microsite.exists
              ? yes(result.microsite.savedPublished)
              : "No saved site",
          ],
          ["Effective public microsite", yes(result.microsite.effectivePublic)],
        ].map(([title, value]) => (
          <div key={title} className="min-w-0 rounded-lg bg-gray-50 p-3">
            <dt className="font-medium">{title}</dt>
            <dd className="mt-1 break-words text-gray-700">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-gray-600">
        A stored trial marker does not establish current Checkout eligibility.
        Unchanged reconciliations do not update the changing-reconciliation
        timestamp; an old/missing date alone does not prove a failed recent
        check. A notice snapshot is historical pricing/context, not a
        replacement access authority.
      </p>
      <p className="rounded-lg bg-amber-50 p-3 text-sm">
        {result.recoveryGuidance}
      </p>
      {h.concerns.length > 0 && (
        <p className="text-sm text-amber-800">
          Evidence review: {h.concerns.map(label).join("; ")}
        </p>
      )}
      <p className="text-sm">
        Retained records/configuration observed:{" "}
        {h.retainedKinds.join(", ") || "none among the seven checked types"}.
        Subscription inactivity creates no deletion deadline. This is not backup
        or restore certification.
      </p>
      {result.checkoutBindingIssue && (
        <p role="alert">
          The current Checkout pointer is missing or belongs to another company.
          Do not infer or transfer a reservation.
        </p>
      )}
      {result.checkout ? (
        <div className="rounded-lg border border-gray-200 p-3 text-sm">
          <h3 className="font-semibold">Current Checkout reservation</h3>
          <p>
            {result.checkout.status} · {result.checkout.plan} · created{" "}
            {date(result.checkout.createdAt)}
          </p>
          <p>
            Lease: {date(result.checkout.leaseUntil)} · provider expiration:{" "}
            {date(result.checkout.providerExpiresAt)} · consent verified:{" "}
            {date(result.checkout.consentVerifiedAt)}
          </p>
          <p>
            Session reference {result.checkout.sessionRef ?? "not recorded"} ·{" "}
            {result.checkout.issue
              ? label(result.checkout.issue)
              : "No flagged stored reservation condition; current provider state still requires verification."}
          </p>
        </div>
      ) : (
        <p className="text-sm">
          No company-bound current Checkout reservation is recorded.
        </p>
      )}
      <div
        className="flex flex-wrap gap-2"
        role="group"
        aria-label="Subscription diagnostic records"
      >
        {["notices", "calendars", "work"].map((value) => (
          <button
            key={value}
            className="btn-secondary min-h-11"
            aria-pressed={tab === value}
            onClick={() => setTab(value)}
          >
            {value === "work"
              ? "Existing-work verification"
              : value === "notices"
                ? "Notice history"
                : "Calendar state"}
          </button>
        ))}
      </div>
      {tab === "notices" ? (
        <NoticeAccounts
          key={`${companyId}:${refreshKey}`}
          auth={auth}
          companyId={companyId}
          refreshKey={refreshKey}
        />
      ) : tab === "calendars" ? (
        <CalendarRecords
          key={`${companyId}:${refreshKey}`}
          auth={auth}
          companyId={companyId}
          refreshKey={refreshKey}
        />
      ) : (
        <WorkRecords
          key={`${companyId}:${refreshKey}`}
          auth={auth}
          companyId={companyId}
          refreshKey={refreshKey}
        />
      )}
      <Procedures />
    </section>
  );
}
type Scope = { auth: Auth; companyId: Id<"companies">; refreshKey: number };
function NoticeAccounts({ auth, companyId, refreshKey }: Scope) {
  const [cursors, setCursors] = useState<(string | null)[]>([null]),
    [selected, setSelected] = useState<
      Id<"subscriptionNoticeAccounts"> | undefined
    >();
  const result = useQuery(D.noticeAccounts, {
    ...auth,
    companyId,
    refreshKey,
    cursor: cursors.at(-1)!,
  });
  const accountId =
    result?.page.find((row) => row.id === selected)?.id ?? result?.page[0]?.id;
  return (
    <div className="space-y-3">
      <p className="text-xs text-gray-600">
        Company-bound notice accounts, 10 per page. Unbound/pre-provisioning
        accounts are not attributed to this company.
      </p>
      {!result ? (
        <p role="status">Loading notice accounts…</p>
      ) : !accountId ? (
        <p>
          No company-bound notice account on this page. Missing history is not
          proof that no lifecycle event occurred.
        </p>
      ) : (
        <>
          <label className="block text-sm font-medium">
            Stored subscription account
            <select
              className="input-field mt-1 min-h-11 w-full"
              value={accountId}
              onChange={(e) =>
                setSelected(e.target.value as Id<"subscriptionNoticeAccounts">)
              }
            >
              {result.page.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.subscriptionRef} · snapshot {date(row.updatedAt)}
                </option>
              ))}
            </select>
          </label>
          <NoticeRecords
            key={accountId}
            auth={auth}
            companyId={companyId}
            refreshKey={refreshKey}
            accountId={accountId}
          />
        </>
      )}
      <Pager
        disabled={!result}
        previous={
          cursors.length > 1
            ? () => {
                setSelected(undefined);
                setCursors((c) => c.slice(0, -1));
              }
            : undefined
        }
        next={
          result && !result.isDone
            ? () => {
                setSelected(undefined);
                setCursors((c) => [...c, result.continueCursor]);
              }
            : undefined
        }
      />
    </div>
  );
}
function NoticeRecords({
  auth,
  companyId,
  refreshKey,
  accountId,
}: Scope & { accountId: Id<"subscriptionNoticeAccounts"> }) {
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const result = useQuery(D.notices, {
    ...auth,
    companyId,
    accountId,
    refreshKey,
    cursor: cursors.at(-1)!,
  });
  return (
    <div className="space-y-3">
      <p className="text-xs text-gray-600">
        25 persisted notice records per page. Accepted means provider
        acceptance, not delivery. Failed is retryable; rejected is definite
        rejection; unknown requires investigation; missed must not be replayed
        automatically.
      </p>
      {!result ? (
        <p role="status">Loading notices…</p>
      ) : !result.page.length ? (
        <p>No persisted notices on this page.</p>
      ) : (
        result.page.map((row) => (
          <article
            key={row.id}
            className="rounded-lg border border-gray-200 p-3 text-sm"
          >
            <p className="font-semibold">
              {label(row.kind)} · {row.status}
              {row.needsReview ? " · review" : ""}
            </p>
            <p>
              Due {date(row.dueAt)} · window ends {date(row.expiresAt)} ·
              attempts {row.attempts}
            </p>
            <p>
              Provider reference {row.providerRef ?? "not recorded"} · live
              signal {date(row.signalAt)} · record updated {date(row.updatedAt)}
            </p>
          </article>
        ))
      )}
      <Pager
        disabled={!result}
        previous={
          cursors.length > 1
            ? () => setCursors((c) => c.slice(0, -1))
            : undefined
        }
        next={
          result && !result.isDone
            ? () => setCursors((c) => [...c, result.continueCursor])
            : undefined
        }
      />
    </div>
  );
}
function CalendarRecords({ auth, companyId, refreshKey }: Scope) {
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const result = useQuery(D.calendars, {
    ...auth,
    companyId,
    refreshKey,
    cursor: cursors.at(-1)!,
  });
  return (
    <div className="space-y-3">
      <p className="text-xs text-gray-600">
        Subscription admission and stored suspension are separate from saved
        enablement, classification and other automation rules. No
        credentials/feed URLs are returned.
      </p>
      {!result ? (
        <p role="status">Loading calendars…</p>
      ) : (
        <>
          <p className="text-sm">
            Current subscription gate permits generation:{" "}
            {yes(result.subscriptionGatePermitsGeneration)}. This alone does not
            establish that any reservation can generate a job.
          </p>
          {!result.page.length && (
            <p>No retained calendar connections on this page.</p>
          )}
          {result.page.map((row) => (
            <article
              key={row.id}
              className="rounded-lg border border-gray-200 p-3 text-sm"
            >
              <p>
                {row.platform} · saved enabled: {yes(row.enabled)} ·
                subscription-suspended: {date(row.subscriptionSuspendedAt)}
              </p>
              <p>
                Recovery generation floor:{" "}
                {row.generationNotBefore ?? "not recorded"} · last successful
                sync: {date(row.lastSyncAt)} · last checked:{" "}
                {date(row.lastCheckedAt)} · {row.lastSyncStatus}
              </p>
            </article>
          ))}
        </>
      )}
      <Pager
        disabled={!result}
        previous={
          cursors.length > 1
            ? () => setCursors((c) => c.slice(0, -1))
            : undefined
        }
        next={
          result && !result.isDone
            ? () => setCursors((c) => [...c, result.continueCursor])
            : undefined
        }
      />
    </div>
  );
}
function WorkRecords({ auth, companyId, refreshKey }: Scope) {
  const [status, setStatus] = useState<
      "in_progress" | "submitted" | "rework_requested"
    >("in_progress"),
    [cursors, setCursors] = useState<(string | null)[]>([null]);
  const result = useQuery(D.work, {
    ...auth,
    companyId,
    refreshKey,
    status,
    cursor: cursors.at(-1)!,
  });
  return (
    <div className="space-y-3">
      <label className="block text-sm font-medium">
        Existing-work state
        <select
          className="input-field mt-1 min-h-11 w-full"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as typeof status);
            setCursors([null]);
          }}
        >
          {["in_progress", "submitted", "rework_requested"].map((value) => (
            <option key={value} value={value}>
              {label(value)}
            </option>
          ))}
        </select>
      </label>
      <p className="text-xs text-gray-600">
        10 jobs per page. Current eligible access is not proof of historical
        admission. During restriction, missing execution or boundary evidence
        requires review, never an administrator unlock.
      </p>
      {!result ? (
        <p role="status">Loading work diagnostics…</p>
      ) : !result.page.length ? (
        <p>No jobs in this state on this page.</p>
      ) : (
        result.page.map((row) => (
          <article
            key={row.id}
            className="rounded-lg border border-gray-200 p-3 text-sm"
          >
            <p className="font-semibold">
              {row.scheduledDate} · {label(row.status)}
            </p>
            <p>
              {row.reason === "admitted_execution"
                ? "Verified continuation evidence"
                : row.reason === "boundary_review"
                  ? "Restriction timing requires independent verification"
                  : row.reason === "execution_review"
                    ? "Historical execution eligibility is not established"
                    : "Current access permits otherwise-authorized work"}
            </p>
            <p>
              Admission record present: {yes(row.proofPresent)} · server
              admission: {date(row.admittedAt)} · current decision:{" "}
              {row.allowed
                ? "allowed under existing permissions"
                : "verification required"}
            </p>
          </article>
        ))
      )}
      <Pager
        disabled={!result}
        previous={
          cursors.length > 1
            ? () => setCursors((c) => c.slice(0, -1))
            : undefined
        }
        next={
          result && !result.isDone
            ? () => setCursors((c) => [...c, result.continueCursor])
            : undefined
        }
      />
    </div>
  );
}
