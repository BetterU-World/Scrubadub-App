import { InvitationRetry } from "./InvitationRetry";
import { InvitationActivation } from "./InvitationActivation";
import { useRef, useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { useTranslation } from "react-i18next";
import { api } from "../../../../../convex/_generated/api";
import { useAuth } from "@/hooks/useAuth";
import { DialogShell } from "@/components/ui/DialogShell";
export function ReviewRequests() {
  const { sessionToken, user } = useAuth();
  const { t } = useTranslation();
  const data = useQuery(
    api.reviewRequests.dashboard,
    user?.role === "owner" && sessionToken ? { sessionToken } : "skip",
  );
  const save = useMutation(api.reviewRequests.saveSettings),
    prepare = useMutation(api.reviewRequests.requestManual),
    cancel = useMutation(api.reviewRequests.cancel);
  const [selected, setSelected] = useState(""),
    [language, setLanguage] = useState<"en" | "es">("en"),
    [confirm, setConfirm] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const attempt = useRef<{ payload: string; key: string } | null>(null);
  if (user?.role !== "owner") return null;
  if (!data)
    return (
      <section className="card" aria-busy="true">
        {t("common.loading")}
      </section>
    );
  // Existing server readiness distinguishes global/operator gates from owner actions.
  // Missing or older dashboard contracts remain upcoming, never implicitly enabled.
  const ownerActionRequired = [
    "business_reply_to_required",
    "company_activation_required",
  ].includes(data.deliveryBlocker);
  const available =
    ownerActionRequired ||
    (data.operationalReady === true && data.deliveryBlocker === "");
  const candidate = data.candidates.find(
    (c) => (c.jobId ?? c.relationshipId) === selected,
  );
  const operation = async (action: () => Promise<unknown>, success: string) => {
    setBusy(true);
    setMessage("");
    try {
      await action();
      setMessage(t(success));
    } catch {
      setMessage(t("reviewRequests.failed"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="card space-y-4 min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold">
          {t("reviewDelivery.emailInvitations")}
        </h2>
        {!available && (
          <span className="rounded-full bg-gray-100 px-3 py-1 text-sm font-medium">
            {t("reviewDelivery.comingSoon")}
          </span>
        )}
      </div>
      {!available ? (
        <div className="space-y-3">
          <p>{t("reviewDelivery.upcomingDescription")}</p>
          <p className="text-sm text-gray-600">
            {t("reviewDelivery.shareInstead")}
          </p>
          <a
            href="#review-collection"
            className="btn-secondary touch-target inline-flex"
          >
            {t("reviewDelivery.reviewLink")}
          </a>
        </div>
      ) : (
        <>
          <p
            role="note"
            className="rounded border border-gray-200 bg-gray-50 p-3"
          >
            {t(
              data.deliveryBlocker === "business_reply_to_required"
                ? "reviewDelivery.replyToRequired"
                : !data.deliveryActivated ||
                    data.deliveryBlocker === "company_activation_required"
                  ? "reviewDelivery.freshActivationRequired"
                  : "reviewDelivery.checksRequired",
            )}
          </p>
          <InvitationActivation
            disabled={data.operationalReady === false}
            businessReplyTo={data.businessReplyTo}
          />
          {data.deliveryBlocker === "business_reply_to_required" && (
            <a className="underline" href="/owner/settings/company">
              {t("reviewDelivery.businessContactSettings")}
            </a>
          )}
          {(!data.eligible || !data.collectionEnabled) && (
            <p>{t("reviewRequests.unavailable")}</p>
          )}
          {data.deliveryActivated && (
            <>
              <div className="space-y-2">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={data.enabled}
                    disabled={busy || !data.eligible || !data.collectionEnabled}
                    onChange={(e) =>
                      void operation(
                        () =>
                          save({
                            sessionToken: sessionToken!,
                            enabled: e.target.checked,
                            delayHours: data.delayHours,
                          }),
                        "reviewRequests.saved",
                      )
                    }
                  />
                  {t(
                    data.deliveryActivated
                      ? "reviewDelivery.automation"
                      : "reviewRequests.automation",
                  )}
                </label>
                <p className="text-sm text-gray-600">
                  {t("reviewRequests.cooldown")}
                </p>
                <label className="block">
                  {t("reviewRequests.delay")}
                  <select
                    className="input mt-1 w-full"
                    value={data.delayHours}
                    disabled={busy}
                    onChange={(e) =>
                      void operation(
                        () =>
                          save({
                            sessionToken: sessionToken!,
                            enabled: data.enabled,
                            delayHours: Number(e.target.value) as 0 | 24 | 48,
                          }),
                        "reviewRequests.saved",
                      )
                    }
                  >
                    <option value={0}>{t("reviewRequests.immediate")}</option>
                    <option value={24}>{t("reviewRequests.hours24")}</option>
                    <option value={48}>{t("reviewRequests.hours48")}</option>
                  </select>
                </label>
              </div>
              <h3 className="font-medium">{t("reviewRequests.manual")}</h3>
              <p className="text-sm">{t("reviewRequests.limit")}</p>
              <label className="block">
                {t("reviewRequests.recipient")}
                <select
                  className="input mt-1 w-full"
                  value={selected}
                  disabled={busy || !data.eligible || !data.collectionEnabled}
                  onChange={(e) => {
                    setSelected(e.target.value);
                    const c = data.candidates.find(
                      (c) => (c.jobId ?? c.relationshipId) === e.target.value,
                    );
                    setLanguage(c?.language ?? "en");
                  }}
                >
                  <option value="">{t("reviewRequests.choose")}</option>
                  {data.candidates.map((c) => (
                    <option
                      key={c.jobId ?? c.relationshipId}
                      value={c.jobId ?? c.relationshipId}
                    >
                      {c.label}
                      {c.jobId ? "" : " · " + t("reviewRequests.general")}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                {t("reviewRequests.language")}
                <select
                  className="input mt-1 w-full"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value as "en" | "es")}
                >
                  <option value="en">English</option>
                  <option value="es">Español</option>
                </select>
              </label>
              <button
                className="btn-secondary touch-target"
                disabled={
                  !candidate ||
                  busy ||
                  (data.deliveryActivated &&
                    (!candidate.permissionGranted ||
                      candidate.existingRequest ||
                      !!candidate.deliveryBlocker ||
                      !!data.deliveryBlocker))
                }
                onClick={() => setConfirm(true)}
              >
                {t(
                  data.deliveryActivated
                    ? "reviewDelivery.send"
                    : "reviewRequests.prepare",
                )}
              </button>
              <DialogShell
                open={confirm && !!candidate}
                onOpenChange={setConfirm}
                title={t(
                  data.deliveryActivated
                    ? "reviewDelivery.confirmSend"
                    : "reviewRequests.confirmTitle",
                )}
              >
                {candidate && (
                  <div className="space-y-3 break-words">
                    <p>
                      {t(
                        data.deliveryActivated
                          ? "reviewDelivery.sendCopy"
                          : "reviewRequests.confirmBody",
                      )}
                    </p>
                    <p>
                      {candidate.companyName} → {candidate.email}
                    </p>
                    <p>
                      {language === "es"
                        ? "Comparte tu opinión"
                        : "Share your feedback"}
                    </p>
                    <p className="text-sm">{candidate.destination}</p>
                    <button
                      className="btn-primary touch-target"
                      disabled={busy}
                      onClick={() => {
                        const payload = JSON.stringify({
                          selected,
                          language,
                          email: candidate.email,
                          destination: candidate.destination,
                          companyName: candidate.companyName,
                        });
                        if (attempt.current?.payload !== payload)
                          attempt.current = {
                            payload,
                            key: crypto.randomUUID().replace(/-/g, ""),
                          };
                        void operation(
                          async () => {
                            await prepare({
                              sessionToken: sessionToken!,
                              relationshipId: candidate.relationshipId,
                              jobId: candidate.jobId,
                              language,
                              requestKey: attempt.current!.key,
                              expectedEmail: candidate.email,
                              expectedDestination: candidate.destination,
                              expectedCompanyName: candidate.companyName,
                              confirmed: true,
                              sendConfirmed: data.deliveryActivated === true,
                            });
                            setConfirm(false);
                          },
                          data.deliveryActivated
                            ? "reviewDelivery.queued"
                            : "reviewRequests.prepared",
                        );
                      }}
                    >
                      {t(
                        data.deliveryActivated
                          ? "reviewDelivery.confirmSend"
                          : "reviewRequests.confirm",
                      )}
                    </button>
                    <button
                      className="btn-secondary touch-target"
                      disabled={busy}
                      onClick={() => setConfirm(false)}
                    >
                      {t("common.cancel")}
                    </button>
                  </div>
                )}
              </DialogShell>
              {data.deliveryActivated &&
                candidate &&
                !candidate.permissionGranted && (
                  <p>{t("reviewDelivery.permissionRequired")}</p>
                )}
              {candidate?.deliveryBlocker ===
                "pilot_recipient_not_authorized" && (
                <p>{t("reviewDelivery.pilotRecipientRestricted")}</p>
              )}
              {data.deliveryActivated && candidate?.existingRequest && (
                <p>{t("reviewDelivery.existingRequest")}</p>
              )}
            </>
          )}
        </>
      )}
      {data.history.length > 0 && (
        <>
          <h3 className="font-medium">{t("reviewRequests.history")}</h3>
          {data.history.length === 0 ? (
            <p>{t("reviewRequests.empty")}</p>
          ) : (
            <ul className="space-y-3">
              {data.history.map((r) => (
                <li key={r.id} className="rounded border p-3 break-words">
                  <p>{r.recipientEmail}</p>
                  <p>
                    {t(
                      "reviewRequests." +
                        (r.source === "manual" ? "manualLabel" : "automatic"),
                    )}{" "}
                    · {t("reviewRequests.status." + r.status)}
                  </p>
                  <p className="text-sm">
                    {t("reviewRequests.scheduledFor")}:{" "}
                    {new Date(r.scheduledAt).toLocaleString()}
                  </p>
                  {available &&
                    r.deliveryAuthorized &&
                    ["failed", "unknown"].includes(r.status) && (
                      <InvitationRetry requestId={r.id} />
                    )}
                  {r.failureReason && (
                    <p>
                      {t(
                        [
                          "communication_foundation_required",
                          "sender_setup_required",
                          "sender_or_suppression_setup_required",
                          "sender_configuration_changed",
                          "frozen_content_changed",
                          "old_activation",
                          "old_operational_activation",
                          "operational_activation_required",
                          "pilot_configuration_required",
                          "pilot_company_not_authorized",
                          "pilot_recipient_not_authorized",
                          "historical_approval",
                        ].includes(r.failureReason)
                          ? "reviewDelivery.invitationUnavailable"
                          : "reviewDelivery.reason." + r.failureReason,
                        { defaultValue: t("reviewRequests.revalidation") },
                      )}
                    </p>
                  )}
                  {r.completedAt && <p>{t("reviewRequests.completed")}</p>}
                  {["scheduled", "claimed", "failed", "unknown"].includes(
                    r.status,
                  ) && (
                    <button
                      className="btn-secondary touch-target mt-2"
                      disabled={busy}
                      onClick={() =>
                        void operation(
                          () =>
                            cancel({
                              sessionToken: sessionToken!,
                              requestId: r.id,
                            }),
                          r.deliveryAuthorized
                            ? "reviewDelivery.cancelRecorded"
                            : "reviewRequests.cancelled",
                        )
                      }
                    >
                      {t("common.cancel")}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {available && data.deliveryActivated && (
        <p className="text-sm text-gray-600">
          {t(
            data.deliveryActivated
              ? "reviewDelivery.retryCopy"
              : "reviewRequests.retryBlocked",
          )}
        </p>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
