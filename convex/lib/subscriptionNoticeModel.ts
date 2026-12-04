import { v } from "convex/values";
export const billingSnapshot = v.object({
  subscriptionId: v.string(), customerId: v.string(), status: v.string(), renewing: v.boolean(),
  createdAt: v.number(), plan: v.string(), amount: v.number(), currency: v.string(),
  interval: v.union(v.literal("month"), v.literal("year")), intervalCount: v.number(), anchor: v.number(),
  scheduledEnd: v.optional(v.number()), trialEnd: v.optional(v.number()), awardedUntil: v.optional(v.number()),
  discounts: v.array(v.object({ id: v.string(), description: v.string(), start: v.number(), end: v.optional(v.number()) })),
});
export const lifecycleNoticeKind = v.union(v.literal("payment_failed"), v.literal("grace_reminder"), v.literal("restricted"), v.literal("cancellation_scheduled"), v.literal("cancellation_reminder"), v.literal("access_ended"), v.literal("cancellation_reversed"), v.literal("payment_recovered"), v.literal("reactivated"));
export const lifecycleSignal = v.object({ kind: lifecycleNoticeKind, targetAt: v.number(), occurredAt: v.number(), semanticKey: v.string() });
export const communicationContext = v.object({ companyName: v.string(), timezone: v.string(), enforced: v.boolean(), accessAllowed: v.boolean(), complimentary: v.optional(v.boolean()) });
export const noticeKind = v.union(v.literal("confirmation"), v.literal("trial"), v.literal("promotion"), v.literal("annual"), v.literal("trial_24h"), v.literal("promotion_24h"), lifecycleNoticeKind);
export const noticeStatus = v.union(v.literal("pending"), v.literal("claimed"), v.literal("accepted"),
  v.literal("unknown"), v.literal("failed"), v.literal("superseded"), v.literal("missed"), v.literal("rejected"));
export const noticeRow = v.object({
  _id: v.id("subscriptionNotices"), _creationTime: v.number(), accountId: v.id("subscriptionNoticeAccounts"),
  eventKey: v.string(), kind: noticeKind, targetAt: v.number(), dueAt: v.number(), expiresAt: v.number(), status: noticeStatus,
  fingerprint: v.string(), attempts: v.number(), firstAttemptAt: v.optional(v.number()), leaseUntil: v.optional(v.number()),
  providerId: v.optional(v.string()), signal: v.optional(lifecycleSignal), deliveryFingerprint: v.optional(v.string()), updatedAt: v.number(),
});
