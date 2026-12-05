import { v } from "convex/values";

export const FEEDBACK_CONSENT_VERSION = "testimonial-v1";
export const FEEDBACK_PUBLICATION_SCOPE =
  "company_controlled_testimonial_displays";
export const feedbackConsentFields = {
  publicationConsent: v.optional(v.boolean()),
  publicationConsentAt: v.optional(v.number()),
  publicationConsentVersion: v.optional(v.string()),
  publicationScope: v.optional(v.literal(FEEDBACK_PUBLICATION_SCOPE)),
  publicDisplayName: v.optional(v.string()),
};

type Consent = {
  publicationConsent?: boolean;
  publicationConsentAt?: number;
  publicationConsentVersion?: string;
  publicationScope?: string;
  publicDisplayName?: string;
};
export function validPublicDisplayName(name: string) {
  return (
    name.length > 0 &&
    name.length <= 80 &&
    !/[@\r\n\x00-\x1f\x7f]|https?:|www\./i.test(name) &&
    (name.match(/\d/g)?.length ?? 0) < 5
  );
}
export function hasPublicationConsent(feedback: Consent) {
  return (
    feedback.publicationConsent === true &&
    Number.isFinite(feedback.publicationConsentAt) &&
    feedback.publicationConsentVersion === FEEDBACK_CONSENT_VERSION &&
    feedback.publicationScope === FEEDBACK_PUBLICATION_SCOPE &&
    typeof feedback.publicDisplayName === "string" &&
    validPublicDisplayName(feedback.publicDisplayName)
  );
}
export function isPublicTestimonial(
  feedback: Consent & { status: string; featuredOnSite?: boolean },
) {
  return (
    feedback.status === "reviewed" &&
    feedback.featuredOnSite === true &&
    hasPublicationConsent(feedback)
  );
}
