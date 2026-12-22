import { useState } from "react";
import { Link } from "wouter";
import { usePaginatedQuery } from "convex/react";
import { useTranslation } from "react-i18next";
import { api } from "../../../../../convex/_generated/api";
import { PageHeader } from "@/components/ui/PageHeader";
import type { EstimateAuth } from "./SmartEstimateBuilder";
import { workHref } from "./EstimatingWorkspace";
import { estimatePreview } from "./EstimateControls";
export function SavedWorkList({ auth }: { auth: EstimateAuth }) {
  const { t, i18n } = useTranslation();
  const [kind, setKind] = useState<"estimates" | "walkthroughs">("estimates"),
    [archived, setArchived] = useState(false);
  const page = usePaginatedQuery(
    api.mutations.smartEstimates.listWork,
    { ...auth, kind, archived },
    { initialNumItems: 25 },
  );
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <PageHeader
        title={t("workspace.savedWork")}
        back={{ href: "/requests", label: t("navigation.backToRequests") }}
      />
      <div className="flex flex-wrap gap-3">
        <Link
          className="btn-primary min-h-11 inline-flex items-center"
          href="/estimates/quick"
        >
          {t("quickEstimate.title")}
        </Link>
        <Link
          className="btn-secondary min-h-11 inline-flex items-center"
          href="/walkthroughs/start"
        >
          {t("workspace.start")}
        </Link>
      </div>
      <div className="flex flex-wrap gap-3">
        {(["estimates", "walkthroughs"] as const).map((value) => (
          <button
            key={value}
            className={
              value === kind ? "btn-primary min-h-11" : "btn-secondary min-h-11"
            }
            aria-pressed={kind === value}
            onClick={() => setKind(value)}
          >
            {t(`workspace.${value}`)}
          </button>
        ))}
        <label className="flex min-h-11 items-center gap-2">
          <input
            type="checkbox"
            checked={archived}
            onChange={(e) => setArchived(e.target.checked)}
          />
          {t("estimateDrafts.showArchived")}
        </label>
      </div>
      <p className="text-sm text-gray-600">{t("workspace.discoveryHelp")}</p>
      <ul className="space-y-3">
        {page.results.map((row) => {
          const price = row.input
            ? estimatePreview(row.input, [], row.override).calculation
            : undefined;
          return (
            <li key={row.estimateId ?? row.walkthroughId}>
              <Link
                href={workHref(row)}
                className="card block hover:border-primary-500"
              >
                <h2 className="font-semibold">
                  {row.title || t("estimateDrafts.untitled")}
                </h2>
                <p>
                  {row.context?.serviceType
                    ? t(`walkthroughs.types.${row.context.serviceType}`)
                    : t(
                        row.estimateId
                          ? "workspace.estimates"
                          : "workspace.walkthroughs",
                      )}
                  {row.walkthroughId && row.estimateId
                    ? ` · ${t("workspace.walkthroughs")}`
                    : ""}
                </p>
                <p>
                  {price
                    ? new Intl.NumberFormat(i18n.language, {
                        style: "currency",
                        currency: "USD",
                      }).format(price.approvedBaseCents / 100)
                    : t("workspace.incomplete")}{" "}
                  ·{" "}
                  {t(
                    `workspace.basis.${row.context?.quoteBasis ?? row.input?.cadence ?? "one_time"}`,
                  )}
                </p>
                <p className="text-sm text-gray-600">
                  {t(
                    row.archived
                      ? "workspace.archived"
                      : row.requestId
                        ? "estimateDrafts.linked"
                        : "workspace.private",
                  )}{" "}
                  · {new Date(row.updatedAt).toLocaleString(i18n.language)}{" "}
                  {row.walkthroughStatus &&
                    ` · ${t("walkthroughs.statuses." + row.walkthroughStatus)}`}
                </p>
              </Link>
            </li>
          );
        })}
      </ul>
      {page.status === "LoadingFirstPage" && (
        <p role="status">{t("common.loading")}</p>
      )}
      {page.status === "Exhausted" && !page.results.length && (
        <p>{t("estimateDrafts.empty")}</p>
      )}
      {page.status === "CanLoadMore" && (
        <button
          className="btn-secondary min-h-11"
          onClick={() => page.loadMore(25)}
        >
          {t("estimateDrafts.more")}
        </button>
      )}
    </div>
  );
}
