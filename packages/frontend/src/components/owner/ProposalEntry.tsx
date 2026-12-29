import { Link } from "wouter";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/hooks/useAuth";
import { useWorkspaceRestriction } from "@/components/shared/RestrictedWorkspace";
export function ProposalEntry() {
  const { user } = useAuth(); const { restricted } = useWorkspaceRestriction(); const { t } = useTranslation();
  if (!user || (user.role !== "owner" && !user.canManageSalesAndCommercial)) return null;
  return <div className="flex flex-col gap-2 sm:flex-row">{!restricted && <Link href="/proposals/new" className="btn-secondary inline-flex min-h-11 items-center justify-center">{t("proposals.create")}</Link>}<Link href="/proposals" className="btn-secondary inline-flex min-h-11 items-center justify-center">{t("proposalWorkspace.title")}</Link></div>;
}
