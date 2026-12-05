import { expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { legalDocuments, findLegalDocument, publicLegalDocument, currentLegalDocument, readyLegalRelease } from "../../../shared/legal/registry";
import { approvedLegalRelease, previouslyPublishedLegalReleases } from "../../../shared/legal/release";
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
  expect(readyLegalRelease({ version: "candidate-2026-12-05-v1", recurringTermsVersion: "recurring-test-v2", publishedAt: 1, effectiveAt: 2, postalAddressVerified: true, legalReviewApproved: true, companyTermsAcceptance: true })).toBe(false);
});
