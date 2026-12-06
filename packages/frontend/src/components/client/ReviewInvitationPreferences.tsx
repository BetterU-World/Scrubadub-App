import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { useTranslation } from "react-i18next";
import { api } from "../../../../../convex/_generated/api";
import { useClientAuth } from "@/hooks/useClientAuth";
export function ReviewInvitationPreferences() {
  const { clientUserId, sessionToken } = useClientAuth(),
    { t } = useTranslation();
  const rows = useQuery(
    api.reviewInvitationPreferences.preferences,
    clientUserId && sessionToken ? { clientUserId, sessionToken } : "skip",
  );
  const save = useMutation(api.reviewInvitationPreferences.setPreference);
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  return (
    <section className="card space-y-3">
      <h2 className="text-lg font-semibold">
        {t("reviewDelivery.preferenceTitle")}
      </h2>
      <p>{t("reviewDelivery.permissionCopy")}</p>
      {rows?.map((r) => (
        <label
          key={r.companyId}
          className="flex min-h-[44px] items-center gap-3"
        >
          <input
            type="checkbox"
            checked={r.granted}
            disabled={busy || (r.suppressed && !r.granted)}
            onChange={async (e) => {
              if (!sessionToken || !clientUserId) return;
              const granted = e.target.checked;
              setBusy(true);
              try {
                await save({
                  sessionToken,
                  clientUserId,
                  companyId: r.companyId,
                  granted,
                });
                setMessage(t("reviewDelivery.preferenceSaved"));
              } catch {
                setMessage(t("reviewRequests.failed"));
              } finally {
                setBusy(false);
              }
            }}
          />
          <span>
            {r.companyName}
            {r.suppressed && (
              <span className="block">
                {t("reviewDelivery.providerSuppressed")}
              </span>
            )}
          </span>
        </label>
      ))}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
