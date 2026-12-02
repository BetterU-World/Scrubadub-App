import { useState } from "react";
import { useQuery } from "convex/react";
import { Link } from "wouter";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { useAuth } from "@/hooks/useAuth";
import { cancellationReasonLabels } from "@/components/settings/CancellationFeedback";

const date = (at: number) => new Date(at).toLocaleString();
function reasonLabel(reason: string) {
  return (
    cancellationReasonLabels[
      reason as keyof typeof cancellationReasonLabels
    ]?.[0] ?? reason.replace(/_/g, " ")
  );
}
export function SubscriptionHistory({
  companyId,
}: {
  companyId: Id<"companies">;
}) {
  const { user, sessionToken } = useAuth();
  const result = useQuery(
    api.subscriptionLifecycle.history,
    user?.isSuperadmin && sessionToken
      ? { userId: user._id, sessionToken, companyId }
      : "skip",
  );
  return (
    <section className="card space-y-3">
      <h2 className="font-semibold">Subscription activity & feedback</h2>
      <p className="text-xs text-gray-600">
        Newly captured events only. Missing historical reasons and request dates
        are unavailable. Pre-cancellation feedback does not confirm
        cancellation.
      </p>
      {!result ? (
        <p role="status">Loading history…</p>
      ) : !result.records.length ? (
        <p>
          No captured history. Current stored billing status is shown above.
        </p>
      ) : (
        result.records.map((r) => (
          <article key={r.id} className="border-t border-gray-200 pt-3 text-sm">
            <p className="font-semibold">
              {r.kind} · {date(r.at)}
            </p>
            <p className="break-all text-gray-600">
              {r.subscriptionId} · {r.plan} · {r.context}
            </p>
            {r.reason && <p>{reasonLabel(r.reason)}</p>}
            {r.comment && (
              <p className="whitespace-pre-wrap break-words">{r.comment}</p>
            )}
          </article>
        ))
      )}
      {result?.limited && (
        <p>
          Showing the newest 100 activity records and 100 feedback records for
          this company.
        </p>
      )}
    </section>
  );
}
export function SubscriptionRetention() {
  const { user, sessionToken } = useAuth();
  const [filters, setFilters] = useState({
    from: "",
    to: "",
    reason: "",
    context: "",
    stage: "",
    plan: "",
  });
  const auth =
    user?.isSuperadmin && sessionToken
      ? { userId: user._id, sessionToken }
      : null;
  const report = useQuery(
    api.subscriptionLifecycle.feedbackReport,
    auth
      ? {
          ...auth,
          from: filters.from
            ? Date.parse(filters.from + "T00:00:00Z")
            : undefined,
          to: filters.to
            ? Date.parse(filters.to + "T23:59:59.999Z")
            : undefined,
          reason: filters.reason || undefined,
          context: filters.context || undefined,
          stage: filters.stage || undefined,
          plan: filters.plan || undefined,
        }
      : "skip",
  );
  const activity = useQuery(
    api.subscriptionLifecycle.recentActivity,
    auth ?? "skip",
  );
  const change = (key: keyof typeof filters, value: string) =>
    setFilters((f) => ({ ...f, [key]: value }));
  return (
    <div className="space-y-6">
      <section className="card space-y-4">
        <h2 className="text-lg font-semibold">Cancellation feedback</h2>
        <p className="text-sm text-gray-600">
          Cancellation episodes, not customer counts or paid churn. One episode
          can contain both SCRUB and Stripe responses. SCRUB's explicit reason
          takes precedence. Historical feedback is unavailable unless captured.
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm">
            From (UTC)
            <input
              type="date"
              className="input w-full"
              value={filters.from}
              onChange={(e) => change("from", e.target.value)}
            />
          </label>
          <label className="text-sm">
            Through (UTC)
            <input
              type="date"
              className="input w-full"
              value={filters.to}
              onChange={(e) => change("to", e.target.value)}
            />
          </label>
          <label className="text-sm">
            Plan
            <input
              className="input w-full"
              value={filters.plan}
              onChange={(e) => change("plan", e.target.value)}
              maxLength={100}
            />
          </label>
          <label className="text-sm">
            Reason
            <select
              className="input w-full"
              value={filters.reason}
              onChange={(e) => change("reason", e.target.value)}
            >
              <option value="">All reasons</option>
              {Object.entries(cancellationReasonLabels).map(([key, label]) => (
                <option key={key} value={key}>
                  {label[0]}
                </option>
              ))}
              {[
                "customer_service",
                "low_quality",
                "written_feedback_only",
                "no_feedback",
              ].map((r) => (
                <option key={r} value={r}>
                  {reasonLabel(r)}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            Customer context
            <select
              className="input w-full"
              value={filters.context}
              onChange={(e) => change("context", e.target.value)}
            >
              <option value="">All contexts</option>
              <option value="Trial">Trial (payment unverified)</option>
              <option value="Previously paid">
                Previously paid (verified)
              </option>
              <option value="Payment history unavailable">
                Unknown payment history
              </option>
            </select>
          </label>
          <label className="text-sm">
            Stage
            <select
              className="input w-full"
              value={filters.stage}
              onChange={(e) => change("stage", e.target.value)}
            >
              <option value="">All stages</option>
              {["Scheduled", "Ended", "Reversed"].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
        </div>
        {!report ? (
          <p role="status">Loading cancellation episodes…</p>
        ) : (
          <>
            {report.limited && (
              <p role="status" className="text-amber-800">
                This view covers the newest 200 episodes in the date range.
                Narrow the dates to inspect older records; totals below describe
                this cohort only.
              </p>
            )}
            <p>
              <strong>
                {report.responded} of {report.total}
              </strong>{" "}
              matching cancellation episodes have feedback (
              {report.total
                ? Math.round((report.responded / report.total) * 100)
                : 0}
              %). {report.noFeedback} have no feedback. {report.unavailable}{" "}
              have unavailable historical feedback.
            </p>
            <p className="text-xs text-gray-600">
              Reason percentages use the {report.responded} responding episodes
              in this filtered cohort. Responses do not represent all customers.
              Date filters use first observed event time.
            </p>
            <div className="flex flex-wrap gap-3 text-sm">
              <span>
                Scheduled episodes:{" "}
                {report.rows.filter((r) => r.stage === "Scheduled").length}
              </span>
              <span>
                Ended episodes:{" "}
                {report.rows.filter((r) => r.stage === "Ended").length}
              </span>
              <span>
                Trial episodes:{" "}
                {
                  report.rows.filter((r) => r.context.startsWith("Trial"))
                    .length
                }
              </span>
              <span>
                Previously paid episodes:{" "}
                {
                  report.rows.filter((r) =>
                    r.context.startsWith("Previously paid"),
                  ).length
                }
              </span>
              <span>
                Payment-related terminations:{" "}
                {
                  report.rows.filter(
                    (r) =>
                      r.stage === "Ended" &&
                      ["payment_failed", "payment_disputed"].includes(
                        r.terminationReason,
                      ),
                  ).length
                }
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {Object.entries(report.reasons).map(([reason, count]) => (
                <button
                  key={reason}
                  className="btn-secondary text-sm"
                  onClick={() => change("reason", reason)}
                >
                  {reasonLabel(reason)}: {count} (
                  {report.responded
                    ? Math.round((count / report.responded) * 100)
                    : 0}
                  %)
                </button>
              ))}
            </div>
            {!report.rows.length && (
              <p>No captured cancellation episodes match these filters.</p>
            )}
            {report.rows.map((r) => (
              <article
                key={r.id}
                className="space-y-1 border-t border-gray-200 pt-3 text-sm"
              >
                <Link
                  className="font-semibold text-primary-700 underline"
                  href={`/admin/companies/${r.companyId}`}
                >
                  {r.company}
                </Link>
                <p>
                  {r.stage} · {date(r.at)} · {r.plan} · {r.context}
                </p>
                <p className="break-all text-gray-600">
                  {r.subscriptionId} · {reasonLabel(r.reason)} · Termination
                  cause: {r.terminationReason}
                </p>
                {r.feedback.map((f, i) => (
                  <div key={i} className="rounded bg-gray-50 p-2">
                    <p className="font-medium">
                      {f.source}: {reasonLabel(f.reason)}
                    </p>
                    <p className="whitespace-pre-wrap break-words">
                      {f.comment || "No written feedback"}
                    </p>
                  </div>
                ))}
              </article>
            ))}
          </>
        )}
      </section>
      <section className="card space-y-3">
        <h2 className="text-lg font-semibold">Recent subscription activity</h2>
        <p className="text-xs text-gray-600">
          Newest 50 captured events by receipt. No historical events are
          inferred from current company status.
        </p>
        {activity === undefined ? (
          <p role="status">Loading activity…</p>
        ) : !activity.length ? (
          <p>No activity captured yet.</p>
        ) : (
          activity.map((e) => (
            <article
              key={e.id}
              className="border-t border-gray-200 pt-3 text-sm"
            >
              <Link
                className="font-semibold text-primary-700 underline"
                href={`/admin/companies/${e.companyId}`}
              >
                {e.company}
              </Link>
              <p>
                {e.kind} · {date(e.at)} · {e.plan} · {e.context}
              </p>
              <p>{reasonLabel(e.reason)}</p>
            </article>
          ))
        )}
      </section>
    </div>
  );
}
