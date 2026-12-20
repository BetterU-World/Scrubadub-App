import { useRef, useState } from "react";
import { usePaginatedQuery, useQuery } from "convex/react";
import { Link, useLocation, useSearch } from "wouter";
import { useTranslation } from "react-i18next";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { useAuth } from "@/hooks/useAuth";
import { PageHeader } from "@/components/ui/PageHeader";
import { PageLoader } from "@/components/ui/LoadingSpinner";
import { ServicePricingPanel } from "@/components/owner/ServicePricingPanel";
import { ResidentialInvoicePanel } from "@/components/owner/ResidentialInvoicePanel";
import { HistoricalClientAssociation } from "@/components/owner/HistoricalClientAssociation";
import { CommercialInvoiceCard } from "@/components/owner/CommercialInvoiceCard";

function CommercialBilling() {
  const { user, sessionToken } = useAuth();
  const { t } = useTranslation();
  const account = new URLSearchParams(useSearch()).get("account") || "";
  const [, navigate] = useLocation();
  const [message, setMessage] = useState("");
  const { results, status, loadMore } = usePaginatedQuery((api as any).queries.invoiceCandidates.accounts,
    user && sessionToken ? { userId: user._id, sessionToken } : "skip", { initialNumItems: 20 });
  return <section className="space-y-4">
    <label className="block font-medium">{t("invoiceCreation.chooseAccount")}
      <select className="input-field mt-2" value={account} onChange={e => { navigate("/invoices/new?billing=commercial" + (e.target.value ? "&account=" + encodeURIComponent(e.target.value) : "")); setMessage(""); }}>
        <option value="">{t("invoiceCreation.selectAccount")}</option>
        {results.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select>
    </label>
    {status === "LoadingFirstPage" && <p role="status">{t("common.loading")}</p>}
    {status === "CanLoadMore" && <button type="button" className="btn-secondary" onClick={() => loadMore(20)}>{t("invoiceCreation.moreAccounts")}</button>}
    {status === "Exhausted" && !results.length && <p>{t("invoiceCreation.noAccounts")}</p>}
    {message && <p role="status">{message}</p>}
    {account && <CommercialInvoiceCard key={account} commercialAccountId={account as Id<"commercialAccounts">} onToast={text => setMessage(text)} />}
  </section>;
}

export function CreateInvoicePage() {
  const { user, sessionToken } = useAuth();
  const { t, i18n } = useTranslation();
  const [, navigate] = useLocation();
  const params = new URLSearchParams(useSearch());
  const jobId = params.get("job");
  const commercial = params.get("billing") === "commercial";
  const [associatedJob, setAssociatedJob] = useState("");
  const selectedPanel = useRef<HTMLElement>(null);
  const [mode, setMode] = useState<"ready" | "attention">("ready");
  const [search, setSearch] = useState("");
  const [submittedSearch, setSubmittedSearch] = useState("");
  const [from, setFrom] = useState("");
  const [through, setThrough] = useState("");
  const allowed = user?.role === "owner" || user?.canManageInvoices === true;
  const canManagePricing = user?.role === "owner" || (user?.role === "manager" && user.canManageSalesAndCommercial === true);
  const auth = allowed && user && sessionToken ? { userId: user._id, sessionToken } : null;
  const invalidRange = !!from && !!through && from > through;
  const { results, status, loadMore } = usePaginatedQuery((api as any).queries.invoiceCandidates.list,
    auth && !commercial && !invalidRange ? { ...auth, search: submittedSearch, from: from || undefined, through: through || undefined } : "skip", { initialNumItems: 20 });
  const selected = useQuery((api as any).queries.invoiceCandidates.get, auth && jobId && !commercial ? { ...auth, jobId } : "skip");
  if (!user) return <PageLoader />;
  if (!allowed) return <p role="alert">{t("invoiceCreation.denied")}</p>;
  const rows = results.filter(row => mode === "ready" ? row.reason === "ready" : row.reason !== "ready");
  const money = (value: number) => new Intl.NumberFormat(i18n.language, { style: "currency", currency: "USD" }).format(value / 100);
  const date = (value: string) => new Date(value + "T12:00:00Z").toLocaleDateString(i18n.language);
  const reason = (row: any) => t("invoiceCreation.reasons." + row.reason, { defaultValue: t("invoiceCreation.reasons.invalid_snapshot") });
  const summary = (row: any) => <div className="space-y-1 min-w-0">
    <p className="font-semibold break-words">{row.location || t("invoiceCreation.cleaning")} · {date(row.date)}</p>
    <p className="text-sm break-words">{row.client || t("invoiceCreation.noClient")}</p>
    <p className="text-sm">{row.amountCents === null ? t("invoiceCreation.noPrice") : t("invoiceCreation.agreed", { amount: money(row.amountCents) })}</p>
    <p className="text-sm text-gray-600">{row.existing && row.reason === "existing" ? t("invoiceCreation.existing", { number: row.existing.number, status: t("invoices.statuses." + row.existing.status) }) : reason(row)}</p>
  </div>;
  const workLink = selected ? `/jobs/${selected.jobId}?invoiceReturn=1` : "";
  return <div className="max-w-4xl mx-auto space-y-5">
    <PageHeader title={t("invoiceCreation.title")} description={t("invoiceCreation.description")}
      back={{ href: "/invoices", label: t("invoiceCreation.back") }} />
    <nav className="flex flex-wrap gap-2" aria-label={t("invoiceCreation.kind")}>
      <Link href="/invoices/new?billing=individual" className={commercial ? "btn-secondary" : "btn-primary"} aria-current={!commercial ? "page" : undefined}>{t("invoiceCreation.residential")}</Link>
      <Link href="/invoices/new?billing=commercial" className={commercial ? "btn-primary" : "btn-secondary"} aria-current={commercial ? "page" : undefined}>{t("invoiceCreation.commercial")}</Link>
    </nav>
    {commercial ? <CommercialBilling /> : <>
      {jobId && <section ref={selectedPanel} tabIndex={-1} className="card space-y-4" aria-label={t("invoiceCreation.selected")}>
        <div className="flex justify-between gap-3"><h2 className="font-semibold">{t("invoiceCreation.selected")}</h2>
          <Link href="/invoices/new" className="underline min-h-11">{t("invoiceCreation.change")}</Link></div>
        {selected === undefined ? <p role="status">{t("common.loading")}</p> : selected === null ? <p role="alert">{t("invoiceCreation.unavailable")}</p> : <>
          {summary(selected)}
          {associatedJob === selected.jobId && !["ready", "existing"].includes(selected.reason) && <p role="status">{t("historicalClient.success")}</p>}
          {selected.reason === "commercial_job" ? <Link href={"/invoices/new?billing=commercial" + (selected.commercialAccountId ? "&account=" + selected.commercialAccountId : "")} className="btn-secondary inline-flex">{t("invoiceCreation.commercial")}</Link>
            : selected.reason === "shared_review" ? <Link href={workLink} className="underline inline-flex min-h-11">{t("invoiceCreation.openCleaning")}</Link> : <>
              {selected.reason === "not_approved" || selected.reason === "settlement_review" ?
                <Link href={workLink} className="btn-secondary inline-flex">{t("invoiceCreation.openCleaning")}</Link> : null}
              {selected.reason === "inactive_client" && selected.clientId && (user.role === "owner" || user.canManageClients) &&
                <Link href={`/clients/${selected.clientId}?invoiceJob=${selected.jobId}`} className="underline inline-flex min-h-11">{t("invoiceCreation.reviewClient")}</Link>}
              {["price_pending", "consent_pending", "add_ons_unconfirmed", "legacy_unverified", "invalid_snapshot"].includes(selected.reason) &&
                !canManagePricing && <p>{t("invoiceCreation.askPricing")}</p>}
              {canManagePricing && !selected.existing && ["price_pending", "consent_pending", "legacy_unverified", "add_ons_unconfirmed", "invalid_snapshot"].includes(selected.reason) &&
                <ServicePricingPanel key={"pricing-" + selected.jobId} jobId={selected.jobId} />}
              {selected.reason === "missing_relationship" && <HistoricalClientAssociation jobId={selected.jobId} onAssociated={() => setAssociatedJob(selected.jobId)} />}
              <ResidentialInvoicePanel key={"invoice-" + selected.jobId} jobId={selected.jobId} noClient={selected.reason === "missing_relationship"} />
            </>}
        </>}
      </section>}
      <section className="card space-y-4" aria-label={t("invoiceCreation.chooseCleaning")}>
        <h2 className="font-semibold">{t("invoiceCreation.chooseCleaning")}</h2>
        <div className="flex flex-wrap gap-2">
          {(["ready", "attention"] as const).map(value => <button key={value} type="button" className={mode === value ? "btn-primary" : "btn-secondary"} aria-pressed={mode === value} onClick={() => setMode(value)}>{t("invoiceCreation." + value)}</button>)}
        </div>
        <form className="space-y-3" onSubmit={e => { e.preventDefault(); setSubmittedSearch(search.trim()); }}>
          <label className="block text-sm">{t("invoiceCreation.search")}
            <input type="search" maxLength={100} className="input-field mt-1" value={search} onChange={e => setSearch(e.target.value)} /></label>
          <details><summary className="cursor-pointer min-h-11 py-2 text-sm">{t("invoiceCreation.dates")}</summary><div className="grid sm:grid-cols-2 gap-3">
            <label className="text-sm">{t("invoiceCreation.from")}<input type="date" className="input-field mt-1" value={from} onChange={e => setFrom(e.target.value)} /></label>
            <label className="text-sm">{t("invoiceCreation.through")}<input type="date" className="input-field mt-1" value={through} onChange={e => setThrough(e.target.value)} /></label>
          </div></details>
          <button className="btn-secondary" type="submit">{t("invoiceCreation.find")}</button>
          {(from || through || submittedSearch) && <button type="button" className="ml-3 underline min-h-11" onClick={() => { setFrom(""); setThrough(""); setSearch(""); setSubmittedSearch(""); }}>{t("invoiceCreation.clear")}</button>}
        </form>
        {invalidRange ? <p role="alert">{t("invoiceCreation.invalidDates")}</p> : <>
          {status === "LoadingFirstPage" ? <p role="status">{t("common.loading")}</p> : !rows.length && <p role="status">{t("invoiceCreation.empty")}</p>}
          <div className="space-y-3">{rows.map(row => <button key={row.jobId} type="button" aria-pressed={jobId === row.jobId}
            className="text-left w-full rounded-xl border p-4 hover:border-primary-500 focus-visible:outline-primary-600"
            onClick={() => {
              navigate("/invoices/new?job=" + row.jobId);
              requestAnimationFrame(() => {
                selectedPanel.current?.scrollIntoView({ block: "start" });
                selectedPanel.current?.focus({ preventScroll: true });
              });
            }}>{summary(row)}</button>)}</div>
          {status === "CanLoadMore" || status === "LoadingMore" ? <>
            <p className="text-sm text-gray-600">{t("invoiceCreation.scanHelp")}</p>
            <button type="button" className="btn-secondary" disabled={status === "LoadingMore"} onClick={() => loadMore(20)}>{t("invoiceCreation.more")}</button>
          </> : null}
        </>}
      </section>
    </>}
  </div>;
}