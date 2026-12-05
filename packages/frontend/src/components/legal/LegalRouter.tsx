import { useState, type ReactNode } from "react";
import { useQuery } from "convex/react";
import { useTranslation } from "react-i18next";
import ReactMarkdown from "react-markdown";
import { useLocation } from "wouter";
import { api } from "../../../../../convex/_generated/api";
import { findLegalDocument, legalPath, type LegalDocument, type LegalKind, type LegalLocale } from "../../../../../shared/legal/registry";
import { TermsPage } from "@/pages/public/TermsPage";
import { PrivacyPage } from "@/pages/public/PrivacyPage";
import { legalCopy, type LegalView } from "./legalCopy";
import { LegalAcceptance } from "./LegalAcceptance";
import { candidatePreviewAllowed } from "@/lib/legalRoutes";
const asView = (doc: LegalDocument): LegalView => ({ ...doc, publishedAt: null, effectiveAt: null, acceptanceAvailable: false });
function Languages({ doc, alias = false }: { doc: LegalDocument; alias?: boolean }) {
  const copy = legalCopy[doc.locale];
  return <nav aria-label={copy.language} className="flex flex-wrap gap-3 mb-5 not-prose">
    {(["en", "es"] as const).map(locale => doc.stage === "historical_capture" && !findLegalDocument(doc.kind, doc.version, locale)
      ? <button key={locale} disabled lang={locale} className="btn-secondary touch-target" aria-label={`${locale === "en" ? "English" : "Español"}: ${copy.unavailable}`}>{locale === "en" ? "English" : "Español"}</button>
      : <a key={locale} lang={locale} hrefLang={locale} className="btn-secondary touch-target"
      aria-current={doc.locale === locale ? "page" : undefined}
      href={alias ? `/${doc.kind}?lang=${locale}` : legalPath({ ...doc, locale })}>{locale === "en" ? "English" : "Español"}</a>)}
  </nav>;
}
export function LegalDocumentScreen({ document: doc, alias = false, acceptance }: { document: LegalView; alias?: boolean; acceptance?: ReactNode }) {
  const copy = legalCopy[doc.locale];
  const headingId = (children: ReactNode) => String(children) === doc.subscriptionsHeading ? "subscriptions" : undefined;
  return <main lang={doc.locale} className="min-h-screen bg-gray-50 px-4 py-8 sm:py-12">
    <div className="mx-auto max-w-3xl break-words">
      <Languages doc={doc} alias={alias} />
      <h1 className="text-3xl font-bold text-gray-900 mb-4">{doc.title}</h1>
      {doc.stage === "historical_capture" && <aside className="mb-5 rounded border border-gray-300 bg-white p-4"><strong>{copy.archived}</strong><p>{copy.captured}</p></aside>}
      {doc.stage === "candidate" && <p role="status" className="mb-5 rounded border border-amber-400 bg-amber-50 p-4">{copy.preview}</p>}
      {doc.publishedAt !== null && <p>{copy.published}: <time dateTime={new Date(doc.publishedAt).toISOString()}>{new Date(doc.publishedAt).toISOString()}</time></p>}
      {doc.effectiveAt !== null && <p>{copy.effective}: <time dateTime={new Date(doc.effectiveAt).toISOString()}>{new Date(doc.effectiveAt).toISOString()}</time></p>}
      <p className="text-sm text-gray-600 mb-6">{doc.version}</p>
      <article className="prose prose-gray max-w-none prose-a:break-words" aria-label={doc.title}>
        <ReactMarkdown components={{ h2: ({ children }) => <h2 id={headingId(children)}>{children}</h2>, h3: ({ children }) => <h3 id={headingId(children)}>{children}</h3> }}>{doc.content}</ReactMarkdown>
      </article>
      {acceptance}
      <a href="/" className="btn-secondary touch-target inline-flex mt-8">{copy.home}</a>
    </div>
  </main>;
}
function CurrentLegal({ kind, locale, legacySubscriptionLink = false }: { kind: LegalKind; locale: LegalLocale; legacySubscriptionLink?: boolean }) {
  const [refreshKey] = useState(() => crypto.getRandomValues(new Uint32Array(1))[0]);
  // Frozen pre-publication Checkout copy uses this exact English fragment URL.
  // New purchases use immutable version paths; never retarget an old acceptance link.
  const current = useQuery(api.legalDocuments.current, legacySubscriptionLink ? "skip" : { kind, locale, refreshKey });
  if (current) return <LegalDocumentScreen document={current} alias acceptance={<LegalAcceptance key={`${current.version}:${current.locale}:${current.sha256}`} document={current} />} />;
  // Do not replace or translate the currently published historical text before publication authorization.
  const copy = legalCopy[locale];
  return <><aside lang={locale} className="mx-auto max-w-2xl px-4 pt-6 space-y-3">
    <Languages doc={findLegalDocument(kind, "capture-2026-12-05", "en")!} alias />
    <p>{legacySubscriptionLink ? copy.frozenLink : copy.englishOnly}</p><a className="underline min-h-[44px] inline-flex items-center" href={legalPath({ kind, version: "capture-2026-12-05", locale: "en" })}>{copy.archiveLink}</a>
    </aside><div lang="en">{kind === "terms" ? <TermsPage /> : <PrivacyPage />}</div></>;
}
function VersionLegal({ kind, version, locale }: { kind: LegalKind; version: string; locale: LegalLocale }) {
  const [refreshKey] = useState(() => crypto.getRandomValues(new Uint32Array(1))[0]);
  const local = findLegalDocument(kind, version, locale);
  const preview = candidatePreviewAllowed(import.meta.env.DEV, import.meta.env.VITE_ENABLE_LEGAL_CANDIDATE_PREVIEW);
  const staticView = local?.stage === "historical_capture" || (local?.stage === "candidate" && preview) ? asView(local!) : null;
  const remote = useQuery(api.legalDocuments.version, staticView ? "skip" : { kind, version, locale, refreshKey });
  const doc = staticView ?? remote;
  if (!doc) return <main lang={locale} className="max-w-3xl mx-auto p-6"><p role="status">{legalCopy[locale].unavailable}</p><a href={`/${kind}`} className="btn-secondary touch-target inline-flex mt-4">{kind === "terms" ? "Terms / Términos" : "Privacy / Privacidad"}</a></main>;
  return <LegalDocumentScreen document={doc} acceptance={doc.acceptanceAvailable ? <LegalAcceptance key={`${doc.version}:${doc.locale}:${doc.sha256}`} document={doc} /> : null} />;
}
/** Public entry is outside staff/client/operational gates, with no automatic acceptance or redirects. */
export function LegalRouter() {
  const [pathname] = useLocation();
  const { i18n } = useTranslation();
  const params = new URLSearchParams(window.location.search);
  const locale: LegalLocale = (params.get("lang") ?? i18n.resolvedLanguage ?? i18n.language ?? "en").startsWith("es") ? "es" : "en";
  if (pathname === "/terms" || pathname === "/privacy") return <CurrentLegal kind={pathname === "/terms" ? "terms" : "privacy"} locale={locale} legacySubscriptionLink={pathname === "/terms" && window.location.hash === "#subscriptions"} />;
  const match = /^\/legal\/(privacy|terms)\/([a-zA-Z0-9._-]{1,100})\/(en|es)$/.exec(pathname);
  if (!match) return <main className="p-6"><p role="status">{legalCopy[locale].unavailable}</p><a href="/terms">Terms / Términos</a></main>;
  return <VersionLegal kind={match[1] as LegalKind} version={match[2]} locale={match[3] as LegalLocale} />;
}
