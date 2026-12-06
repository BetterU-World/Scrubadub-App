import { useState } from "react";
import { useMutation } from "convex/react";
import { useTranslation } from "react-i18next";
import { api } from "../../../../../convex/_generated/api";
import { useAuth } from "@/hooks/useAuth";
import { DialogShell } from "@/components/ui/DialogShell";
export function InvitationActivation({
  disabled = false,
  businessReplyTo,
}: {
  disabled?: boolean;
  businessReplyTo?: string | null;
}) {
  const { sessionToken } = useAuth(),
    { t } = useTranslation(),
    activate = useMutation(api.reviewInvitationPreferences.activate);
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  return (
    <div className="space-y-2">
      <button
        className="btn-secondary touch-target"
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        {t("reviewDelivery.activate")}
      </button>
      <DialogShell
        open={open}
        onOpenChange={setOpen}
        title={t("reviewDelivery.activate")}
      >
        <p>{t("reviewDelivery.activationCopy")}</p>
        <p>
          {t("reviewDelivery.replyToConfirmation", {
            email: businessReplyTo ?? "",
          })}
        </p>
        <button
          className="btn-primary touch-target mt-3"
          disabled={busy}
          onClick={async () => {
            if (!sessionToken) return;
            setBusy(true);
            try {
              await activate({
                sessionToken,
                confirmed: true,
                expectedReplyTo: businessReplyTo ?? undefined,
                replyToConfirmed: true,
              });
              setOpen(false);
              setMessage(t("reviewDelivery.activated"));
            } catch {
              setMessage(t("reviewRequests.failed"));
            } finally {
              setBusy(false);
            }
          }}
        >
          {t("reviewDelivery.confirmActivation")}
        </button>
      </DialogShell>
      {message && <p role="status">{message}</p>}
    </div>
  );
}
