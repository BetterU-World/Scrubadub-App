import { expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { legalDocuments, findLegalDocument, publicLegalDocument, currentLegalDocument, readyLegalRelease } from "../../../shared/legal/registry";
import { approvedLegalRelease, previouslyPublishedLegalReleases } from "../../../shared/legal/release";
import type { LegalDocument, LegalRelease } from "../../../shared/legal/registry";
const NOW = Date.parse("2026-12-05T12:00:00Z");
function finalRelease(): LegalRelease {
  return {
    version: "synthetic-final-v2", recurringTermsVersion: "synthetic-recurring-v2",
    publishedAt: NOW - 1000, effectiveAt: NOW + 86400000, companyTermsAcceptance: true,
    publicationReadiness: {
      scope: "Synthetic US-only test scope; not a production applicability determination",
      evidenceRef: "synthetic:founder-contact-and-risk-disposition", decidedAt: NOW - 2000,
      contact: "email_sufficient_for_scope", mandatoryRequirements: "satisfied",
      review: "founder_risk_accepted_without_attorney_review", unresolvedMaterialQuestions: [],
    },
  };
}
function finalDocuments(): LegalDocument[] {
  return (["terms", "privacy"] as const).flatMap(kind => (["en", "es"] as const).map(locale => {
    const content = `Synthetic final ${kind} ${locale}`;
    return { kind, locale, version: "synthetic-final-v2", stage: "final" as const, title: kind, content,
      sha256: createHash("sha256").update(content).digest("hex"), sourceRef: "synthetic fixture",
      sourceSha256: "a".repeat(64), capturedOn: "2026-12-05", subscriptionsHeading: null };
  }));
}
it("pins every immutable payload/hash and preserves only verified English historical captures", () => {
  const pins = JSON.parse(readFileSync(new URL("../../../shared/legal/pinned-digests.json", import.meta.url), "utf8"));
  expect(legalDocuments).toHaveLength(pins.length);
  for (const d of legalDocuments) {
    expect(createHash("sha256").update(d.content).digest("hex")).toBe(d.sha256);
    expect(pins.find((p: any) => p.kind === d.kind && p.version === d.version && p.locale === d.locale)?.sha256).toBe(d.sha256);
    expect(findLegalDocument(d.kind, d.version, d.locale)).toBe(d);
  }
  expect(findLegalDocument("terms", "capture-2026-12-05", "en")?.content).toContain("scrub-recurring-2026-11-11-v1");
  expect(findLegalDocument("privacy", "capture-2026-12-05", "es")).toBeNull();
});
it("cannot publish candidates by changing flags or adding an incomplete/unreviewed release", () => {
  expect(approvedLegalRelease).toBeNull(); expect(previouslyPublishedLegalReleases).toEqual([]);
  for (const enabled of [true, false]) {
    expect(currentLegalDocument("terms", "es", approvedLegalRelease, enabled)).toBeNull();
    expect(publicLegalDocument("privacy", "candidate-2026-12-05-v1", "es", approvedLegalRelease, enabled)).toBeNull();
    expect(publicLegalDocument("terms", "capture-2026-12-05", "en", approvedLegalRelease, enabled)?.stage).toBe("historical_capture");
  }
  expect(readyLegalRelease({ ...finalRelease(), version: "candidate-2026-12-05-v1" })).toBe(false);
});

it.each(["attorney_reviewed", "founder_risk_accepted_without_attorney_review"] as const)("permits resolved email-only publication with an accurately recorded %s disposition", review => {
  const release = finalRelease(); release.publicationReadiness.review = review;
  const documents = finalDocuments();
  expect(readyLegalRelease(release, documents, NOW)).toBe(true);
  expect(currentLegalDocument("terms", "es", release, false, documents)).toBeNull();
  expect(currentLegalDocument("terms", "es", release, true, documents)?.locale).toBe("es");
  expect(release.publicationReadiness.review).toBe(review);
});
it("also permits a verified required postal contact without making attorney review mandatory", () => {
  const release = finalRelease(); release.publicationReadiness.contact = "required_postal_verified";
  expect(readyLegalRelease(release, finalDocuments(), NOW)).toBe(true);
});
it.each([
  { contact: "unresolved" }, { mandatoryRequirements: "unresolved" },
  { unresolvedMaterialQuestions: ["Does an applicable transaction require a postal disclosure?"] },
  { review: "pending" }, { scope: " " }, { evidenceRef: "" },
  { decidedAt: NOW }, { decidedAt: 0 }, { decidedAt: Number.NaN },
  { contact: "email" }, { review: "approved" }, { unresolvedMaterialQuestions: undefined },
])("fails closed on unresolved obligations or incomplete dispositions: %j", patch => {
  for (const review of ["attorney_reviewed", "founder_risk_accepted_without_attorney_review"] as const) {
    const release = finalRelease();
    Object.assign(release.publicationReadiness, { review }, patch);
    expect(readyLegalRelease(release, finalDocuments(), NOW)).toBe(false);
  }
});
it("does not treat obsolete blanket approvals as an applicability or founder risk disposition", () => {
  const { publicationReadiness: _readiness, ...legacy } = finalRelease();
  expect(readyLegalRelease({ ...legacy, postalAddressVerified: true, legalReviewApproved: true } as unknown as LegalRelease, finalDocuments(), NOW)).toBe(false);
});
it("preserves complete bilingual final payload, placeholder, date and prospective-version boundaries", () => {
  const release = finalRelease(); const documents = finalDocuments();
  expect(readyLegalRelease(release, documents.slice(0, 3), NOW)).toBe(false);
  for (const patch of [{ stage: "candidate" }, { content: "CONFIRM CURRENT APPROPRIATE ADDRESS" }, { content: "CONFIRMAR DIRECCIÓN ACTUAL" }, { content: "REVIEW ONLY" }, { sha256: "invalid" }]) {
    expect(readyLegalRelease(release, documents.map((d, i) => i === 0 ? { ...d, ...patch } as LegalDocument : d), NOW)).toBe(false);
  }
  for (const patch of [{ publishedAt: NOW + 1 }, { effectiveAt: NOW - 2000 }, { recurringTermsVersion: "scrub-recurring-2026-11-11-v1" }]) {
    expect(readyLegalRelease({ ...release, ...patch }, documents, NOW)).toBe(false);
  }
});
