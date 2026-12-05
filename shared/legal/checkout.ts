import { currentLegalDocument, legalPath, type LegalRelease } from "./registry";
export const LEGACY_RECURRING_TERMS_VERSION = "scrub-recurring-2026-11-11-v1";
export type LegalReference = { version: string; locale: "en" | "es"; sha256: string; path: string };
export type CheckoutLegalReferences = { terms: LegalReference; privacy: LegalReference };
/** Existing recurring copy is English. References identify that actual language, never imply Spanish assent. */
export function checkoutLegalContext(release: LegalRelease | null, enabled: boolean) {
  const terms = currentLegalDocument("terms", "en", release, enabled);
  const privacy = currentLegalDocument("privacy", "en", release, enabled);
  if (!terms || !privacy) return { termsVersion: LEGACY_RECURRING_TERMS_VERSION, references: undefined };
  const ref = (d: typeof terms): LegalReference => ({ version: d.version, locale: d.locale, sha256: d.sha256, path: legalPath(d) });
  return { termsVersion: release!.recurringTermsVersion, references: { terms: ref(terms), privacy: ref(privacy) } as CheckoutLegalReferences };
}
/** Preserve old fingerprint bytes; new references are bounded to a provider-safe digest. */
export async function checkoutFingerprint(legacy: string, references?: CheckoutLegalReferences) {
  if (!references) return legacy;
  const bytes = new TextEncoder().encode(JSON.stringify({ billing: legacy, legal: references }));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return "legal:" + [...new Uint8Array(digest)].map(n => n.toString(16).padStart(2, "0")).join("");
}
