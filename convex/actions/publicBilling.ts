"use node";

import { founderAccess } from "../lib/founderStripe";

declare const process: { env: Record<string, string | undefined> };

import Stripe from "stripe";
import { subscriptionPeriodEndMs } from "../lib/stripeSubscriptionCompatibility";
import { action } from "../_generated/server";
import { internal } from "../_generated/api";
import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { hashPassword, verifyBcryptPassword } from "../lib/password";
import {
  validatePassword,
  validateEmail,
  validateName,
} from "../lib/validation";

import { issueSession } from "../lib/sessions";
import { getStripeClientOrNull } from "../lib/stripe";
import { requireAppUrl } from "../lib/environment";

function getStripe() {
  return getStripeClientOrNull();
}

/**
 * Legacy public entry returns a neutral account-first continuation.
 * New Checkout requires a verified owner and a durable company identity.
 */
export const createPublicCheckoutSession = action({
  args: {
    email: v.string(),
    plan: v.optional(v.union(v.literal("solo"), v.literal("team"), v.literal("pro"))),
    checkoutAttemptId: v.optional(v.string()),
  },
  returns: v.union(v.string(), v.null()),
  handler: async (_ctx, args): Promise<string | null> => {
    // Uniform account-first continuation: no account lookup, email disclosure,
    // customer creation or unbound subscription attempt for unauthenticated input.
    // Already-issued public sessions retain the verified setup flow below.
    return `${requireAppUrl()}/signup?plan=${args.plan ?? "pro"}`;
  },
});

/**
 * Complete account setup after a successful public checkout.
 * Retrieves the Stripe session to verify payment, then creates
 * the company + owner user and links the Stripe customer.
 */
export const completePublicSetup = action({
  args: {
    stripeSessionId: v.string(),
    name: v.string(),
    password: v.string(),
    companyName: v.string(),
    timezone: v.optional(v.string()),
  },
  handler: async (
    ctx,
    args
  ): Promise<{
    userId: Id<"users">;
    companyId: Id<"companies">;
    sessionToken: string;
    sessionExpiresAt: number;
    sessionIdleExpiresAt: number;
  }> => {
    validatePassword(args.password);
    validateName(args.name);
    validateName(args.companyName);

    const stripe = getStripe();

    // Retrieve checkout session to verify payment
    const session = await stripe.checkout.sessions.retrieve(
      args.stripeSessionId,
      { expand: ["subscription", "customer"] }
    );

    if (session.status !== "complete") {
      throw new Error(
        "Checkout session is not complete. Please try again."
      );
    }
    if (session.metadata?.source !== "public_checkout") {
      throw new Error("This checkout session cannot be used for account setup.");
    }

    const customerId =
      typeof session.customer === "string"
        ? session.customer
        : session.customer?.id;

    if (!customerId) {
      throw new Error("Unable to retrieve payment information.");
    }

    // Get customer email from Stripe
    const customer =
      typeof session.customer === "string"
        ? await stripe.customers.retrieve(session.customer)
        : session.customer;

    if (!customer || customer.deleted) {
      throw new Error("Unable to retrieve customer information.");
    }

    const email = (customer as Stripe.Customer).email?.toLowerCase().trim();
    if (!email) {
      throw new Error("No email associated with this checkout session.");
    }

    validateEmail(email);

    // Get subscription details for syncing
    const subscription =
      typeof session.subscription === "string"
        ? await stripe.subscriptions.retrieve(session.subscription)
        : session.subscription;

    // Hash outside the transaction; all SCRUB records are then reconciled and
    // committed atomically using the Checkout Session ID.
    const passwordHash = await hashPassword(args.password);
    const rawTier = session.metadata?.tier;
    const tier = rawTier === "scrub_solo" || rawTier === "scrub_team" || rawTier === "scrub_pro"
      ? rawTier
      : undefined;
    const provisioned = await ctx.runMutation(
      internal.authInternal.provisionPublicCheckout,
      {
        stripeCheckoutSessionId: session.id,
        stripeCustomerId: customerId,
        stripeSubscriptionId: subscription?.id,
        stripePriceId: subscription?.items?.data?.[0]?.price?.id,
        subscriptionStatus: subscription?.status,
        founderAccess: subscription ? founderAccess(subscription, subscription.created) : undefined,
        currentPeriodEnd: subscription
          ? subscriptionPeriodEndMs(subscription)
          : undefined,
        cancelAtPeriodEnd: subscription?.cancel_at_period_end,
        tier,
        email,
        passwordHash,
        name: args.name,
        companyName: args.companyName,
        timezone: args.timezone ?? "America/New_York",
      }
    );
    const { userId, companyId } = provisioned;

    if (provisioned.alreadyCompleted) {
      const passwordMatches = await verifyBcryptPassword(
        args.password,
        provisioned.passwordHash
      );
      if (!passwordMatches) {
        throw new Error("Setup is already complete. Please sign in instead.");
      }
    }

    // Update Stripe metadata with internal IDs for future webhook correlation
    await stripe.customers.update(customerId, {
      metadata: {
        companyId: companyId,
        ownerUserId: userId,
        source: "public_checkout",
      },
    });

    if (subscription) {
      await stripe.subscriptions.update(subscription.id, {
        metadata: {
          companyId: companyId,
          ownerUserId: userId,
          tier: "cleaning_owner",
        },
      });
    }

    const authSession = await issueSession(ctx, { principalType: "staff", userId });
    return { userId, companyId, ...authSession };
  },
});
