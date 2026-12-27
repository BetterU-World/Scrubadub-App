import { Link } from "wouter";
import { useQuery } from "convex/react";
import { useTranslation } from "react-i18next";
import { api } from "../../../../../convex/_generated/api";
import { useAuth } from "@/hooks/useAuth";
import { useWorkspaceRestriction } from "@/components/shared/RestrictedWorkspace";

export function QuickEstimateEntry({ menu = false }: { menu?: boolean }) {
  const { user, sessionToken } = useAuth();
  const { restricted } = useWorkspaceRestriction();
  const { t } = useTranslation();
  const allowed = useQuery(
    api.queries.smartEstimatePreview.quickAccess,
    user && sessionToken && !restricted
      ? { userId: user._id, sessionToken }
      : "skip",
  );
  if (!allowed || restricted) return null;
  const link = (
    <Link
      href="/estimates/quick"
      className="btn-secondary inline-flex min-h-11 w-full items-center justify-center sm:w-auto"
    >
      {t("quickEstimate.title")}
    </Link>
  );
  const saved = (
    <Link
      href="/estimates/saved"
      className="btn-secondary inline-flex min-h-11 w-full items-center justify-center sm:w-auto"
    >
      {t("workspace.savedWork")}
    </Link>
  );
  const walkthrough = (
    <Link
      href="/walkthroughs/start"
      className="btn-secondary inline-flex min-h-11 w-full items-center justify-center sm:w-auto"
    >
      {t("workspace.start")}
    </Link>
  );
  if (!menu)
    return (
      <>
        {link}
        {walkthrough}
        {saved}
      </>
    );
  return (
    <details className="relative">
      <summary className="btn-secondary flex min-h-11 cursor-pointer items-center justify-center">
        {t("quickEstimate.salesAction")}
      </summary>
      <div className="absolute right-0 z-20 mt-2 w-64 max-w-[calc(100vw-2rem)] space-y-2 rounded-xl border border-gray-200 bg-white p-2 shadow-lg">
        {link}
        {walkthrough}
        {saved}
      </div>
    </details>
  );
}
