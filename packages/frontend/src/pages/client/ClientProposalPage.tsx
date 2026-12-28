import { useState } from "react";
import { Link, useParams } from "wouter";
import { useMutation, useQuery } from "convex/react";
import { useTranslation } from "react-i18next";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { useClientAuth } from "@/hooks/useClientAuth";
import { ProposalContentView } from "@/components/ProposalContentView";
import { ClientPortalShell } from "@/components/client/ClientPortalShell";
import { PageLoader } from "@/components/ui/LoadingSpinner";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
export function ClientProposalPage() {
  const { t } = useTranslation(); const { clientUserId, sessionToken, isLoading, signOut } = useClientAuth(); const params = useParams<{ proposalId: string }>();
  const proposalId = params.proposalId as Id<"proposals">;
  const row = useQuery(api.clientProposals.get, clientUserId && sessionToken ? { clientUserId, sessionToken, proposalId } : "skip");
  const respond = useMutation(api.clientProposals.respond);
  const [decision, setDecision] = useState<"accepted" | "declined">(), [busy, setBusy] = useState(false), [error, setError] = useState("");
  if (isLoading || (clientUserId && row === undefined)) return <PageLoader />;
  if (!clientUserId) return <ClientPortalShell><Link className="btn-primary min-h-11 inline-flex items-center" href={`/client/login?next=${encodeURIComponent(`/client/proposals/${proposalId}`)}`}>{t("clientAuth.signIn")}</Link></ClientPortalShell>;
  return <ClientPortalShell onSignOut={signOut} contentClassName="max-w-4xl"><Link className="block underline min-h-11" href="/client/documents">{t("proposalWorkspace.title")}</Link>
    {row && <ProposalContentView content={row.content} issueNumber={row.issueNumber} />}
    {error && <p role="alert">{error}</p>}
    {row?.status === "sent" ? <div className="mt-4 flex gap-3">{(["accepted", "declined"] as const).map(value => <button className="btn-secondary min-h-11" key={value} disabled={busy} onClick={() => setDecision(value)}>{t(`proposalDelivery.decisions.${value}`)}</button>)}</div> : row && <p className="mt-4">{t(`proposalWorkspace.views.${row.status}`)}</p>}
    <ConfirmDialog open={!!decision} onOpenChange={open => { if (!open) setDecision(undefined); }} title={t(decision ? `proposalDelivery.decisions.${decision}` : "proposalDelivery.review")} description={t("proposalDelivery.confirmDecision")} loading={busy} onConfirm={async () => {
      if (!decision || !row) return; setBusy(true); setError("");
      try { await respond({ clientUserId, sessionToken, proposalId, issueId: row.issueId, decision }); setDecision(undefined); } catch { setError(t("proposalDelivery.changed")); } finally { setBusy(false); }
    }} />
  </ClientPortalShell>;
}
