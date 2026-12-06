import { useState } from "react";
import { useMutation } from "convex/react";
import { useTranslation } from "react-i18next";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { useAuth } from "@/hooks/useAuth";
import { DialogShell } from "@/components/ui/DialogShell";
export function InvitationRetry({
  requestId,
}: {
  requestId: Id<"reviewRequests">;
}) {
  const { sessionToken } = useAuth(),
    { t } = useTranslation(),
    retry = useMutation(api.reviewRequests.retry);
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  return (
    <div>
      <button
        className="btn-secondary touch-target mt-2"
        onClick={() => setOpen(true)}
      >
        {t("reviewDelivery.retry")}
      </button>
      <DialogShell
        open={open}
        onOpenChange={setOpen}
        title={t("reviewDelivery.retry")}
      >
        <p>{t("reviewDelivery.retryCopy")}</p>
        <button
          className="btn-primary touch-target mt-3"
          disabled={busy}
          onClick={async () => {
            if (!sessionToken) return;
            setBusy(true);
            try {
              await retry({ sessionToken, requestId, confirmed: true });
              setOpen(false);
              setMessage(t("reviewDelivery.queued"));
            } catch {
              setMessage(t("reviewRequests.failed"));
            } finally {
              setBusy(false);
            }
          }}
        >
          {t("reviewDelivery.confirmRetry")}
        </button>
      </DialogShell>
      {message && <p role="status">{message}</p>}
    </div>
  );
}
