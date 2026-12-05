import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { useAuth } from "@/hooks/useAuth";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { legalCopy, type LegalView } from "./legalCopy";
export function LegalAcceptance({ document: doc }: { document: LegalView }) {
  const { user, sessionToken } = useAuth();
  if (!doc.acceptanceAvailable || doc.kind !== "terms" || user?.role !== "owner" || !user.companyId || !sessionToken) return null;
  return <OwnerAcceptance key={`${user._id}:${user.companyId}:${doc.version}:${doc.locale}:${doc.sha256}`} document={doc} companyId={user.companyId} sessionToken={sessionToken} />;
}
function OwnerAcceptance({ document: doc, companyId, sessionToken }: { document: LegalView; companyId: Id<"companies">; sessionToken: string }) {
  const accept = useMutation(api.legalDocuments.accept);
  const [affirmative, setAffirmative] = useState(false);
  const [state, setState] = useState<"idle" | "saving" | "recorded" | "failed">("idle");
  const copy = legalCopy[doc.locale];
  return <section aria-label={copy.accept} className="mt-8 border-t border-gray-300 pt-6 space-y-4">
    <p>{copy.optional}</p>
    <label className="flex items-start gap-3 min-h-[44px] py-2">
      <input type="checkbox" className="mt-1 h-5 w-5" checked={affirmative} disabled={state === "saving" || state === "recorded"}
        onChange={e => setAffirmative(e.target.checked)} />
      <span>{copy.affirmation}</span>
    </label>
    <button className="btn-primary touch-target" disabled={!affirmative || state === "saving" || state === "recorded"} onClick={async () => {
      if (!affirmative) return;
      setState("saving");
      try {
        await accept({ sessionToken, companyId, purpose: "company_terms", affirmative: true,
          version: doc.version, locale: doc.locale, payloadSha256: doc.sha256 });
        setState("recorded");
      } catch { setState("failed"); }
    }}>{state === "saving" ? copy.saving : copy.accept}</button>
    {state === "recorded" && <p role="status">{copy.recorded}</p>}
    {state === "failed" && <p role="alert">{copy.failed}</p>}
  </section>;
}
