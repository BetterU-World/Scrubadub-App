import { Component, useState, useEffect, useRef, useCallback, type ReactNode } from "react";
import { useQuery, useMutation } from "convex/react";
import { useTranslation } from "react-i18next";
import { api } from "../../../../../convex/_generated/api";
import { useAuth } from "@/hooks/useAuth";
import { ShareKit } from "./ShareKit";

class LinkLoadBoundary extends Component<{ children: ReactNode; errorText: string; retryText: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (this.state.failed) return <div role="alert" className="card mb-6 text-red-700">{this.props.errorText} <button type="button" className="underline" onClick={() => this.setState({ failed: false })}>{this.props.retryText}</button></div>;
    return this.props.children;
  }
}
export function ConnectYourSite() {
  const { t } = useTranslation();
  return <LinkLoadBoundary errorText={t("connectSite.error")} retryText={t("connectSite.retry")}><ConnectYourSiteContent /></LinkLoadBoundary>;
}
function ConnectYourSiteContent() {
  const { t } = useTranslation();
  const { user, sessionToken } = useAuth();
  const links = useQuery(api.queries.companySites.getIntakeLinks, sessionToken ? { sessionToken } : "skip");
  const ensureToken = useMutation(api.mutations.companySites.ensurePublicRequestToken);
  const setEnabled = useMutation(api.mutations.companySites.setApplicationsEnabled);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState<"request" | "application">("request");
  const autoRequested = useRef(false);
  const run = useCallback(async (kind: "request" | "application") => {
    if (!user?.companyId) return;
    setBusy(true); setError(false); setRetry(kind);
    try {
      if (kind === "request") await ensureToken({ userId: user._id, sessionToken, companyId: user.companyId });
      else await setEnabled({ sessionToken, enabled: !links?.applicationsEnabled });
    } catch { setError(true); } finally { setBusy(false); }
  }, [user?.companyId, user?._id, sessionToken, links?.applicationsEnabled, ensureToken, setEnabled]);
  // Preserve automatic link setup for published marketing sites; setup also works without a site.
  useEffect(() => {
    if (links?.websitePublished && !links.token && !autoRequested.current) {
      autoRequested.current = true;
      void run("request");
    }
  }, [links?.websitePublished, links?.token, run]);
  return <section id="connect-your-site" aria-labelledby="connect-site-title" className="card mb-6">
    <h2 id="connect-site-title" className="text-xl font-semibold">{t("connectSite.title")}</h2>
    <p className="mt-2 text-sm text-gray-600">{t("connectSite.intro")}</p>
    {links === undefined ? <p role="status">{t("connectSite.loading")}</p> : <>
      {!links.token && <button type="button" disabled={busy} className="btn-primary mt-4" onClick={() => void run("request")}>{t("connectSite.generating")}</button>}
      <p className="mt-4 text-sm font-medium">{t("connectSite.application")}</p>
      <p className="mt-1 text-sm font-medium" role="status">{t(links.applicationsEnabled ? "connectSite.enabled" : "connectSite.disabled")}</p>
      <button type="button" disabled={busy} className="btn-secondary mt-2" onClick={() => void run("application")}>{t(links.applicationsEnabled ? "connectSite.disable" : "connectSite.enable")}</button>
      {!links.slug && <p className="mt-2 text-sm">{t("connectSite.setup")}</p>}
      <ShareKit slug={links.slug} publicRequestToken={links.token} brandName={links.companyName} applicationsEnabled={links.applicationsEnabled} websitePublished={links.websitePublished} />
    </>}
    {busy && <p role="status">{t("connectSite.loading")}</p>}
    {error && <div role="alert" className="mt-3 text-red-700">{t("connectSite.error")} <button type="button" disabled={busy} className="underline" onClick={() => void run(retry)}>{t("connectSite.retry")}</button></div>}
    <a className="btn-secondary mt-4 inline-block" href="/feedback#connect-testimonials">{t("connectTestimonials.navigation")}</a>
    <p className="mt-4 text-sm text-gray-600">{t("connectSite.instructions")}</p>
    <a className="btn-secondary mt-4 inline-block" href="/owner/settings/services">{t("companyServices.title")}</a>
    <p className="mt-2 text-sm text-gray-600">{t("connectSite.restriction")}</p>
  </section>;
}
