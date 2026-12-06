import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import {
  FEEDBACK_CONSENT_VERSION,
  FEEDBACK_PUBLICATION_SCOPE,
  validPublicDisplayName,
} from "./feedbackConsent";
export const feedbackSource = v.union(
  v.literal("request_link"),
  v.literal("company_link"),
  v.literal("client_service"),
);
export const feedbackInput = {
  rating: v.number(),
  comment: v.optional(v.string()),
  contactName: v.optional(v.string()),
  contactEmail: v.optional(v.string()),
  publicationConsent: v.optional(v.boolean()),
  publicDisplayName: v.optional(v.string()),
};
export type FeedbackInput = {
  rating: number;
  comment?: string;
  contactName?: string;
  contactEmail?: string;
  publicationConsent?: boolean;
  publicDisplayName?: string;
};
export function feedbackContent(args: FeedbackInput) {
  if (!Number.isInteger(args.rating) || args.rating < 1 || args.rating > 5)
    throw new Error("Rating must be an integer from 1 to 5");
  for (const [value, max] of [
    [args.comment, 1000],
    [args.contactName, 200],
    [args.contactEmail, 200],
  ] as const)
    if (
      value !== undefined &&
      (value.length > max || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value))
    )
      throw new Error("Invalid feedback input");
  if (
    args.contactEmail?.trim() &&
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(args.contactEmail.trim())
  )
    throw new Error("Invalid email");
  const name = args.publicDisplayName?.trim();
  if (
    args.publicDisplayName !== undefined &&
    (!name || !validPublicDisplayName(name))
  )
    throw new Error("Invalid public display name");
  if (args.publicationConsent === true && !name)
    throw new Error("Public display name required");
  return {
    rating: args.rating,
    comment: args.comment?.trim() || undefined,
    contactName: args.contactName?.trim() || undefined,
    contactEmail: args.contactEmail?.trim() || undefined,
    publicationConsent: args.publicationConsent === true,
    ...(args.publicationConsent === true
      ? {
          publicationConsentAt: Date.now(),
          publicationConsentVersion: FEEDBACK_CONSENT_VERSION,
          publicationScope:
            FEEDBACK_PUBLICATION_SCOPE as typeof FEEDBACK_PUBLICATION_SCOPE,
          publicDisplayName: name,
        }
      : {}),
    status: "new" as const,
    createdAt: Date.now(),
  };
}
// Legacy ownership remains authoritative through the request; never backfill consent or verification.
export async function feedbackCompany(
  ctx: Pick<QueryCtx, "db">,
  feedback: Doc<"clientFeedback">,
) {
  if (feedback.clientRequestId) {
    const request = await ctx.db.get(feedback.clientRequestId);
    if (
      !request ||
      (feedback.companyId && request.companyId !== feedback.companyId)
    )
      return null;
    return request.companyId;
  }
  return feedback.companyId ?? null;
}
