import { legalDocumentPayloads } from "./documents";
export type LegalKind = "privacy" | "terms";
export type LegalLocale = "en" | "es";
export type LegalDocument = {
  kind: LegalKind; version: string; locale: LegalLocale;
  stage: "historical_capture" | "candidate" | "final";
  title: string; content: string; sha256: string; sourceRef: string;
  sourceSha256: string; capturedOn: string; subscriptionsHeading: string | null;
};
export type LegalRelease = {
  version: string; publishedAt: number; effectiveAt: number;
  recurringTermsVersion: string;
  publicationReadiness: {
    scope: string;
    evidenceRef: string;
    decidedAt: number;
    contact: "email_sufficient_for_scope" | "required_postal_verified" | "unresolved";
    mandatoryRequirements: "satisfied" | "unresolved";
    review: "attorney_reviewed" | "founder_risk_accepted_without_attorney_review" | "pending";
    unresolvedMaterialQuestions: readonly string[];
  };
  companyTermsAcceptance: boolean;
};
export const legalDocuments: readonly LegalDocument[] = legalDocumentPayloads;
export function legalPath(doc: Pick<LegalDocument, "kind" | "version" | "locale">) {
  return `/legal/${doc.kind}/${encodeURIComponent(doc.version)}/${doc.locale}`;
}
export function findLegalDocument(kind: LegalKind, version: string, locale: LegalLocale, documents = legalDocuments) {
  return documents.find(d => d.kind === kind && d.version === version && d.locale === locale) ?? null;
}
/** A flag cannot publish review text. A reviewed final bilingual payload and explicit release are also required. */
export function readyLegalRelease(release: LegalRelease | null, documents = legalDocuments, now = Date.now()) {
  const readiness = release?.publicationReadiness;
  // These are recorded release decisions, not an automated determination of applicable law.
  // Risk acceptance concerns absent attorney review; it cannot resolve a mandatory obligation.
  if (!release || !readiness ||
      typeof readiness.scope !== "string" || !readiness.scope.trim() ||
      typeof readiness.evidenceRef !== "string" || !readiness.evidenceRef.trim() ||
      !Number.isSafeInteger(readiness.decidedAt) || readiness.decidedAt <= 0 || readiness.decidedAt > release.publishedAt ||
      !["email_sufficient_for_scope", "required_postal_verified"].includes(readiness.contact) ||
      readiness.mandatoryRequirements !== "satisfied" ||
      !["attorney_reviewed", "founder_risk_accepted_without_attorney_review"].includes(readiness.review) ||
      !Array.isArray(readiness.unresolvedMaterialQuestions) || readiness.unresolvedMaterialQuestions.length !== 0 ||
      !/^[a-zA-Z0-9._-]{1,100}$/.test(release.version) ||
      !release.recurringTermsVersion || release.recurringTermsVersion === "scrub-recurring-2026-11-11-v1" || release.recurringTermsVersion.length > 100 ||
      !Number.isSafeInteger(release.publishedAt) || !Number.isSafeInteger(release.effectiveAt) ||
      release.publishedAt <= 0 || release.publishedAt > now || release.effectiveAt < release.publishedAt) return false;
  return (["privacy", "terms"] as const).every(kind => (["en", "es"] as const).every(locale => {
    const d = findLegalDocument(kind, release.version, locale, documents);
    return d?.stage === "final" && /^[a-f0-9]{64}$/.test(d.sha256) &&
      !/CONFIRM CURRENT APPROPRIATE ADDRESS|CONFIRMAR DIRECCIÓN ACTUAL|REVIEW ONLY|SOLO PARA REVISIÓN/.test(d.content);
  }));
}
export function currentLegalDocument(kind: LegalKind, locale: LegalLocale, release: LegalRelease | null,
  enabled: boolean, documents = legalDocuments, now = Date.now()) {
  return enabled && readyLegalRelease(release, documents, now)
    ? findLegalDocument(kind, release!.version, locale, documents) : null;
}
export function publicLegalDocument(kind: LegalKind, version: string, locale: LegalLocale,
  release: LegalRelease | null, enabled: boolean, documents = legalDocuments, now = Date.now()) {
  const d = findLegalDocument(kind, version, locale, documents);
  if (d?.stage === "historical_capture") return d;
  return currentLegalDocument(kind, locale, release, enabled, documents, now)?.version === version ? d : null;
}
