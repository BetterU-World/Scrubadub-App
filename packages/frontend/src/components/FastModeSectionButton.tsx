import { useRef, useState } from "react";
import { useMutation } from "convex/react";
import { useTranslation } from "react-i18next";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { getStaffSessionToken, useAuth } from "@/hooks/useAuth";
import { AsyncButton } from "./ui/AsyncButton";

export function FastModeSectionButton({ formId, section, sectionKey, complete, remainingPhotos = 0, eligibleRemaining, exceptionCount = 0 }: {
  formId: Id<"forms">; section: string; sectionKey?: string; complete: boolean; remainingPhotos?: number; eligibleRemaining?:number; exceptionCount?:number;
}) {
  const { user } = useAuth();
  const { t } = useTranslation();
  const confirm = useMutation(api.mutations.forms.confirmSection);
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  async function submit() {
    if (inFlight.current || complete || eligibleRemaining===0 || !user) return;
    inFlight.current = true; setPending(true); setError(""); setMessage("");
    try {
      const result=await confirm({ formId, section, operationId:crypto.randomUUID(), ...(sectionKey ? { sectionKey } : {}), userId: user._id, sessionToken: getStaffSessionToken() });
      setMessage(t((result?.excludedCount??exceptionCount)>0 ? "exceptions.confirmedEligible" : "fastMode.confirmed", { section }));
    } catch (err) {
      setError(t(err instanceof Error && err.message.includes("Fast Mode eligibility required")
        ? "fastMode.unavailable" : "fastMode.confirmFailed"));
    } finally { inFlight.current = false; setPending(false); }
  }
  return <div className="mt-3 space-y-2">
    <AsyncButton onClick={submit} pending={pending} disabled={complete||eligibleRemaining===0}
      pendingLabel={t("fastMode.confirming")} className="btn-secondary touch-target w-full">
      {t(complete ? "fastMode.sectionComplete" : eligibleRemaining===0 ? "exceptions.noEligible" : "fastMode.confirmSection", { section })}
    </AsyncButton>
    {exceptionCount>0&&<p className="text-sm text-amber-800">{t("exceptions.fastExcluded",{count:exceptionCount})}</p>}
    {message && <p role="status" className="text-sm text-green-700">{message}</p>}
    {remainingPhotos > 0 && <p role="status" className="text-sm text-amber-800">{t("checklists.photosRemaining", { count: remainingPhotos })}</p>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
  </div>;
}
