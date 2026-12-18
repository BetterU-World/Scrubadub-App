import type { Id } from "./_generated/dataModel";
import { deliverMicrositeImage } from "./micrositeMediaHttp";
import { deliverPublicResource, readInspectionFile } from "./micrositeResourcesHttp";
import { requireAppUrl } from "./lib/environment";
import { guestEnabled } from "./lib/guestInvoice";
import { invitationEvents, invitationUnsubscribe } from "./reviewInvitationHttp";
import { bestEffortFounder } from "./lib/founderLaunch";
import { stripeLifecycleSnapshot, stripeCancellationFeedbackChanged } from "./lib/stripeLifecycleSnapshot";
import { founderAccess } from "./lib/founderStripe";
import { subscriptionInvoiceEvidence } from "./lib/subscriptionInvoiceEvidence";
import Stripe from "stripe";
import { subscriptionPeriodEndMs, invoiceSubscriptionId } from "./lib/stripeSubscriptionCompatibility";
import { validatePaymentEventAccount, retrievePaymentIntentForAttempt } from "./lib/invoiceStripeContext";
import { snapshotFromStripeAccount } from "./lib/companyConnectReadiness";
import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { areExternalSideEffectsDisabled, requireStripeSecretKey } from "./lib/environment";

declare const process: { env: Record<string, string | undefined> };

const http = httpRouter();
http.route({path:"/review-invitations/events",method:"POST",handler:invitationEvents});
http.route({path:"/review-invitations/unsubscribe",method:"GET",handler:invitationUnsubscribe});
http.route({path:"/review-invitations/unsubscribe",method:"POST",handler:invitationUnsubscribe});
http.route({ pathPrefix: "/microsite-media/", method: "GET", handler: deliverMicrositeImage });
http.route({ pathPrefix: "/microsite-resource/", method: "GET", handler: deliverPublicResource });
http.route({ path: "/internal/microsite-pdf", method: "GET", handler: readInspectionFile });

function resourceCors(request: Request) {
  const origin = request.headers.get("Origin");
  if (!origin) return null;
  const configured = [process.env.APP_URL, ...(process.env.SCRUB_RESOURCE_ALLOWED_ORIGINS ?? "").split(",")];
  const allowed = configured.map((value) => {
    try { return value?.trim() ? new URL(value.trim()).origin : null; } catch { return null; }
  }).filter(Boolean);
  return allowed.includes(origin) ? origin : null;
}

function resourceHeaders(origin: string | null): HeadersInit {
  return {
    ...(origin ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {}),
    "Access-Control-Allow-Headers": "Authorization, Content-Type, Range",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  };
}

function resourceError(message: string, status: number, origin: string | null) {
  return new Response(JSON.stringify({ error: message }), {
    status, headers: { ...resourceHeaders(origin), "Content-Type": "application/json" },
  });
}

function resourceSession(request: Request) {
  const match = /^Bearer (\S+)$/.exec(request.headers.get("Authorization") ?? "");
  return match?.[1] ?? null;
}

const resourceOptions = httpAction(async (_ctx, request) => {
  const origin = resourceCors(request);
  return origin ? new Response(null, { status: 204, headers: resourceHeaders(origin) }) : new Response(null, { status: 403 });
});

const RESOURCE_RANGE_BYTES = 8 * 1024 * 1024;

async function resourceGeneration(storageId: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(storageId));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("").slice(0, 24);
}

async function serveResourceRange(ctx: any, request: Request, audience: "staff" | "client") {
  const origin = resourceCors(request);
  if (!origin) return resourceError("Origin not allowed", 403, null);
  const sessionToken = resourceSession(request);
  if (!sessionToken) return resourceError("Sign in required", 401, origin);
  const params = new URL(request.url).searchParams;
  const resourceId = params.get("resourceId");
  const match = /^bytes=(\d+)-(\d+)$/.exec(request.headers.get("Range") ?? "");
  if (!resourceId || !match) return resourceError("Resource ID and bounded range required", 400, origin);
  const start = Number(match[1]);
  const end = Number(match[2]);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || end - start + 1 > RESOURCE_RANGE_BYTES) return resourceError("Invalid Resource range", 416, origin);
  try {
    const reference = audience === "staff" ? (internal as any).queries.companyResources.getForRead : (internal as any).queries.clientResources.getForRead;
    const resource = await ctx.runQuery(reference, { sessionToken, resourceId: resourceId as Id<"companyResources"> });
    if (end >= resource.sizeBytes) return resourceError("Range exceeds Resource", 416, origin);
    const generation = await resourceGeneration(resource.storageId);
    const expected = params.get("generation");
    if (expected && expected !== generation) return resourceError("Resource file changed", 409, origin);
    const url = await ctx.storage.getUrl(resource.storageId);
    if (!url) return resourceError("Resource file unavailable", 404, origin);
    const result = await fetch(url, { headers: { Range: `bytes=${start}-${end}` } });
    if (result.status !== 206 || result.headers.get("Content-Range") !== `bytes ${start}-${end}/${resource.sizeBytes}`) return resourceError("Stored Resource range unavailable", 502, origin);
    const body = await result.arrayBuffer();
    if (body.byteLength !== end - start + 1) return resourceError("Stored Resource range changed", 502, origin);
    return new Response(body, { status: 206, headers: {
      ...resourceHeaders(origin), "Content-Type": resource.mimeType, "Content-Range": `bytes ${start}-${end}/${resource.sizeBytes}`,
      "Content-Length": String(body.byteLength), "Accept-Ranges": "bytes", "X-Resource-Generation": generation,
      "Access-Control-Expose-Headers": "Content-Range, Content-Length, Accept-Ranges, X-Resource-Generation",
    } });
  } catch {
    return resourceError("Resource unavailable", 403, origin);
  }
}

const readResource = httpAction(async (ctx, request) => {
  return serveResourceRange(ctx, request, "staff");
});

http.route({ path: "/resources/file", method: "OPTIONS", handler: resourceOptions });
http.route({ path: "/resources/file", method: "GET", handler: readResource });

const readClientResource = httpAction(async (ctx, request) => {
  return serveResourceRange(ctx, request, "client");
});

http.route({ path: "/client/resources/file", method: "OPTIONS", handler: resourceOptions });
http.route({ path: "/client/resources/file", method: "GET", handler: readClientResource });

const stripeWebhook = httpAction(async (ctx, request) => {
  if (areExternalSideEffectsDisabled()) {
    return new Response("External side effects disabled", { status: 503 });
  }
  const payload = await request.text();
  let event: Stripe.Event;

  // Stripe signature verification is always required — no dev bypass.
  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return new Response("Missing stripe-signature header", { status: 400 });
  }

  // Try secrets in order: account (platform), then connect.
  const secretCandidates: Array<{ secret: string; label: string }> = [];
  if (process.env.STRIPE_WEBHOOK_ACCOUNT_SECRET) {
    secretCandidates.push({ secret: process.env.STRIPE_WEBHOOK_ACCOUNT_SECRET, label: "account" });
  }
  if (process.env.STRIPE_WEBHOOK_CONNECT_SECRET) {
    secretCandidates.push({ secret: process.env.STRIPE_WEBHOOK_CONNECT_SECRET, label: "connect" });
  }
  if (secretCandidates.length === 0) {
    console.error("[STRIPE-WEBHOOK] no webhook secrets configured");
    return new Response("Webhook secret not configured", { status: 500 });
  }

  const stripe = new Stripe(requireStripeSecretKey());
  let matchedSecret: string | null = null;

  for (const candidate of secretCandidates) {
    try {
      // Use constructEventAsync — Convex httpAction runs in a V8 isolate
      // without Node.js crypto, so the synchronous constructEvent fails.
      event = await stripe.webhooks.constructEventAsync(payload, signature, candidate.secret);
      matchedSecret = candidate.label;
      break;
    } catch (verifyErr: any) {
      console.warn(`[STRIPE-WEBHOOK] verification failed with "${candidate.label}" secret`, {
        error: verifyErr?.message ?? String(verifyErr),
      });
    }
  }

  if (!matchedSecret) {
    console.error("[STRIPE-WEBHOOK] signature verification failed against all configured secrets");
    return new Response("Invalid signature", { status: 400 });
  }

  // event is guaranteed assigned when matchedSecret is truthy
  const verifiedEvent = event!;

  const claim = await ctx.runMutation(
    internal.mutations.billing.beginStripeWebhookEvent,
    {
      stripeEventId: verifiedEvent.id,
      eventType: verifiedEvent.type,
      now: Date.now(),
    }
  );
  if (claim === "completed") {
    return new Response(null, { status: 200 });
  }
  // A live claim is not durable completion. Ask Stripe to retry rather than
  // acknowledge a potentially interrupted attempt. The existing lease bounds work.
  if (claim === "processing") return new Response("Webhook processing in progress", { status: 503, headers: { "Retry-After": "300" } });

  try {
    switch (verifiedEvent.type) {
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        if (matchedSecret !== "account" || verifiedEvent.account) break;
        const subscription = verifiedEvent.data.object as Stripe.Subscription;
        const subCustomerId =
          typeof subscription.customer === "string"
            ? subscription.customer
            : subscription.customer?.id ?? "";
        const priceId = subscription.items?.data?.[0]?.price?.id ?? "";
        const currentPeriodEnd = subscriptionPeriodEndMs(subscription);
        let reactivatedFrom: string | null = null;
        if (verifiedEvent.type === "customer.subscription.created" && ["active", "trialing"].includes(subscription.status)) await bestEffortFounder(async () => {
          reactivatedFrom = await ctx.runQuery(internal.subscriptionLifecycle.reactivationEvidence, { customerId: subCustomerId, subscriptionId: subscription.id, eventCreated: verifiedEvent.created });
        });
        if (currentPeriodEnd === undefined) console.warn("[STRIPE-WEBHOOK] subscription period unavailable; past-due grace disabled", { eventId: verifiedEvent.id });

        const syncResult = await ctx.runMutation(internal.mutations.billing.syncSubscription, {
          stripeCustomerId: subCustomerId,
          stripeSubscriptionId: subscription.id,
          stripePriceId: priceId,
          status: subscription.status,
          currentPeriodEnd,
          cancelAtPeriodEnd: !!(subscription.cancel_at_period_end || subscription.cancel_at),
          subscriptionCancelAt: subscription.cancel_at ? subscription.cancel_at * 1000 : undefined,
          eventCreated: verifiedEvent.created,
          communicationAt: verifiedEvent.created * 1000,
          trialStart: subscription.trial_start ? subscription.trial_start * 1000 : undefined,
          trialEnd: subscription.trial_end ? subscription.trial_end * 1000 : undefined,
          endedAt: subscription.ended_at ? subscription.ended_at * 1000 : undefined,
        });

        if (syncResult === "identity_review" || process.env.SCRUB_ENABLE_SUBSCRIPTION_RECONCILIATION_V1 === "true") await ctx.scheduler.runAfter(0,
          internal.actions.billing.reconcileCustomerSubscription, { customerId: subCustomerId,
            ...(syncResult === "identity_review" ? { trigger: "webhook" as const, communicationAt: verifiedEvent.created * 1000 } : {}) });

        if (process.env.SCRUB_ENABLE_SUBSCRIPTION_NOTICES === "true" && process.env.SCRUB_SUBSCRIPTION_EMAIL_OWNER === "scrub") {
          await ctx.scheduler.runAfter(0, internal.actions.subscriptionNotices.refresh, { subscriptionId: subscription.id, customerId: subCustomerId });
        }
        // Record affiliate attribution on new subscription
        if (verifiedEvent.type === "customer.subscription.created") {
          await ctx.runMutation(internal.mutations.billing.recordAttribution, {
            stripeCustomerId: subCustomerId,
            stripeSubscriptionId: subscription.id,
            attributionType: "subscription_created",
          });
        }

        await bestEffortFounder(async () => {
          const previous = verifiedEvent.data.previous_attributes as { status?: string } | undefined;
          // Creation or initial incomplete-to-access only; edits/renewals are not starts.
          if (verifiedEvent.type !== "customer.subscription.created" &&
              !(verifiedEvent.type === "customer.subscription.updated" && previous?.status === "incomplete")) return;
          const access = founderAccess(subscription, verifiedEvent.created);
          if (access) await ctx.runMutation(internal.founderNotifications.billing, { customerId: subCustomerId, subscriptionId: subscription.id, access });
        });
        // Independent of company-level canonical ordering and entitlement selection.
        // A failed history transaction retries via the existing verified webhook ledger.
        const lifecyclePrevious = verifiedEvent.data.previous_attributes as Partial<Stripe.Subscription> | undefined;
        await ctx.runMutation(internal.subscriptionLifecycle.observe, {
          snapshot: stripeLifecycleSnapshot(subscription), eventCreated: verifiedEvent.created * 1000,
          eventId: verifiedEvent.id, previousStatus: lifecyclePrevious?.status,
          previousScheduled: lifecyclePrevious && ("cancel_at_period_end" in lifecyclePrevious || "cancel_at" in lifecyclePrevious)
            ? !!(lifecyclePrevious.cancel_at_period_end || lifecyclePrevious.cancel_at) : undefined,
          previousRequestedAt: lifecyclePrevious?.canceled_at ? lifecyclePrevious.canceled_at * 1000 : undefined,
          intentId: subscription.metadata?.scrub_cancellation_intent,
          feedbackChanged: stripeCancellationFeedbackChanged(lifecyclePrevious, subscription),
          reactivatedFrom: reactivatedFrom ?? undefined,
          deleted: verifiedEvent.type === "customer.subscription.deleted",
        });

        break;
      }
      case "invoice.paid": {
        if (matchedSecret !== "account" || verifiedEvent.account) break;
        const invoice = verifiedEvent.data.object as Stripe.Invoice;
        const evidence = subscriptionInvoiceEvidence(invoice, verifiedEvent);
        if (evidence) await ctx.runMutation(internal.mutations.billing.recordSubscriptionInvoice, { evidence, communicationAt: verifiedEvent.created * 1000 });
        if (evidence && process.env.SCRUB_ENABLE_SUBSCRIPTION_RECONCILIATION_V1 === "true") await ctx.scheduler.runAfter(0,
          internal.actions.billing.reconcileCustomerSubscription, { customerId: evidence.customerId });
        // Extract string IDs — Stripe may expand these to full objects
        const invoiceCustomerId =
          typeof invoice.customer === "string"
            ? invoice.customer
            : invoice.customer?.id ?? null;
        const invoiceSubscription = invoiceSubscriptionId(invoice);

        if (invoiceCustomerId && invoiceSubscription) {
          const attrArgs = {
            stripeCustomerId: invoiceCustomerId,
            stripeSubscriptionId: invoiceSubscription,
            attributionType: "invoice_paid" as const,
            stripeInvoiceId: invoice.id,
            amountCents: invoice.amount_paid,
            currency: invoice.currency,
          };
          await ctx.runMutation(
            internal.mutations.billing.recordAttribution,
            attrArgs,
          );
          await bestEffortFounder(() => ctx.runMutation(internal.founderNotifications.recordPaymentCheck, {
            customerId: invoiceCustomerId, subscriptionId: invoiceSubscription, invoiceId: invoice.id, eventId: verifiedEvent.id,
          }));
        } else {
          console.warn("[STRIPE-WEBHOOK] skipping recordAttribution — missing customerId or subscriptionId", {
            eventId: verifiedEvent.id,
            invoiceCustomerId,
            invoiceSubscriptionId: invoiceSubscription,
          });
        }
        break;
      }
      case "checkout.session.completed": {
        const session = verifiedEvent.data.object as Stripe.Checkout.Session;
        const meta = session.metadata ?? {};
        if (matchedSecret === "account" && !verifiedEvent.account && session.mode === "subscription" &&
            meta.subscriptionTermsVersion && session.status === "complete") {
          const customerId = typeof session.customer === "string" ? session.customer : session.customer?.id;
          const subscriptionId = typeof session.subscription === "string" ? session.subscription : session.subscription?.id;
          if (session.consent?.terms_of_service !== "accepted" || !customerId || !subscriptionId ||
              !session.custom_text?.submit?.message || !session.custom_text?.terms_of_service_acceptance?.message) {
            throw new Error("Subscription Checkout consent evidence is incomplete");
          }
          await ctx.runMutation(internal.mutations.billing.recordCheckoutConsent, {
            ...(meta.scrubCheckoutAttempt ? { checkoutAttemptId: meta.scrubCheckoutAttempt } : {}),
            stripeCheckoutSessionId: session.id, stripeCustomerId: customerId, stripeSubscriptionId: subscriptionId,
            termsVersion: meta.subscriptionTermsVersion, disclosure: session.custom_text?.submit?.message, consentText: session.custom_text?.terms_of_service_acceptance?.message,
            stripeEventId: verifiedEvent.id, completedEventAt: verifiedEvent.created * 1000,
          });
          if (meta.scrubCheckoutAttempt) await ctx.runMutation(internal.subscriptionRecovery.webhookCheckout, {
            candidate: meta.scrubCheckoutAttempt, sessionId: session.id, customerId, subscriptionId,
            fingerprint: meta.scrubCheckoutFingerprint ?? "", disclosure: session.custom_text.submit.message,
            consentText: session.custom_text.terms_of_service_acceptance.message,
          });
          if (process.env.SCRUB_ENABLE_SUBSCRIPTION_NOTICES === "true" && process.env.SCRUB_SUBSCRIPTION_EMAIL_OWNER === "scrub") {
            await ctx.scheduler.runAfter(0, internal.actions.subscriptionNotices.refresh, { subscriptionId, customerId, confirmation: true });
          }
        }
        // Handle settlement payments
        if (
          meta.type === "settlement_payment" &&
          matchedSecret === "account" && !verifiedEvent.account &&
          meta.settlementId &&
          session.payment_status === "paid"
        ) {
          const paymentIntentId =
            typeof session.payment_intent === "string"
              ? session.payment_intent
              : (session.payment_intent as any)?.id ?? undefined;

          await ctx.runMutation(
            internal.mutations.settlements.markSettlementPaidViaStripe,
            {
              settlementId: meta.settlementId as any,
              stripeCheckoutSessionId: session.id,
              stripePaymentIntentId: paymentIntentId,
              // A company ID is not a Stripe destination account ID. Do not fabricate provenance.
              payerUserId: meta.payerUserId
                ? (meta.payerUserId as any)
                : undefined,
            },
          );
        }

        // Handle settlement batch payments
        if (
          meta.type === "settlement_batch" &&
          matchedSecret === "account" && !verifiedEvent.account &&
          meta.batchId &&
          session.payment_status === "paid"
        ) {
          const paymentIntentId =
            typeof session.payment_intent === "string"
              ? session.payment_intent
              : (session.payment_intent as any)?.id ?? undefined;

          await ctx.runMutation(
            internal.mutations.settlements.markSettlementBatchPaidViaStripe,
            {
              batchId: meta.batchId as any,
              stripeCheckoutSessionId: session.id,
              stripePaymentIntentId: paymentIntentId,
              payerUserId: meta.payerUserId
                ? (meta.payerUserId as any)
                : undefined,
            },
          );
        }

        // Handle cleaner payout payments
        if (
          meta.type === "cleaner_payout" &&
          matchedSecret === "account" && !verifiedEvent.account &&
          meta.cleanerPaymentId &&
          session.payment_status === "paid"
        ) {
          const paymentIntentId =
            typeof session.payment_intent === "string"
              ? session.payment_intent
              : (session.payment_intent as any)?.id ?? undefined;

          await ctx.runMutation(
            internal.mutations.cleanerPayments.markCleanerPaidViaStripe,
            {
              cleanerPaymentId: meta.cleanerPaymentId as any,
              stripeCheckoutSessionId: session.id,
              stripePaymentIntentId: paymentIntentId,
              payerUserId: meta.payerUserId
                ? (meta.payerUserId as any)
                : undefined,
            },
          );
        }
        if (meta.type === "invoice_payment" && session.payment_status === "paid") {
          const attemptId = meta.invoicePaymentAttemptId;
          const paymentIntentId = typeof session.payment_intent === "string" ? session.payment_intent : (session.payment_intent as any)?.id;
          const attempt: any = await ctx.runQuery((internal as any).invoicePaymentInternal.getByCheckoutSession, { sessionId: session.id });
          if (!attempt) {
            await ctx.runMutation((internal as any).invoicePaymentInternal.recordException, { sessionId: session.id, paymentIntentId, invoiceIdCandidate: meta.invoiceId, companyIdCandidate: meta.companyId, reason: "unknown_payment_attempt", amountCents: session.amount_total ?? undefined, currency: session.currency ?? undefined });
            // Metadata is only a candidate. Never use it to replace a frozen Session.
            if (attemptId) {
              const candidate: any = await ctx.runQuery((internal as any).invoicePaymentInternal.getMetadataCandidate, { candidate: attemptId });
              if (candidate?.stripeCheckoutSessionId && validatePaymentEventAccount(candidate, verifiedEvent.account, matchedSecret)) await ctx.runMutation((internal as any).invoicePaymentInternal.reconcileAttempt, { attemptId: candidate._id, sessionId: candidate.stripeCheckoutSessionId, reason: "checkout_session_identity_mismatch" });
            }
            break;
          }
          const reject = async (reason: string) => {
            await ctx.runMutation((internal as any).invoicePaymentInternal.recordException, { sessionId: session.id, paymentIntentId, invoiceIdCandidate: meta.invoiceId, companyIdCandidate: meta.companyId, reason, amountCents: session.amount_total ?? undefined, currency: session.currency ?? undefined });
            await ctx.runMutation((internal as any).invoicePaymentInternal.reconcileAttempt, { attemptId: attempt._id, sessionId: session.id, reason });
          };
          if (!validatePaymentEventAccount(attempt, verifiedEvent.account, matchedSecret)) {
            await reject("stripe_event_account_mismatch");
            break;
          }
          if (String(attempt._id) !== attemptId || !paymentIntentId) {
            await reject("missing_or_mismatched_payment_identity");
            break;
          }
          // Transient read failures return 500 for replay, never mark paid.
          const intent = await retrievePaymentIntentForAttempt(stripe, attempt, paymentIntentId);
          if (intent.id !== paymentIntentId || intent.status !== "succeeded" || intent.amount_received !== session.amount_total || intent.amount !== session.amount_total || intent.currency !== session.currency || intent.livemode !== verifiedEvent.livemode || session.livemode !== verifiedEvent.livemode || intent.metadata?.invoicePaymentAttemptId !== attemptId || intent.metadata?.invoiceId !== meta.invoiceId || intent.metadata?.companyId !== meta.companyId) {
            await reject("stripe_payment_intent_mismatch");
            break;
          }
          await ctx.runMutation((internal as any).invoicePaymentInternal.applySuccess, { attemptId: attempt._id, sessionId: session.id, paymentIntentId, amountCents: session.amount_total ?? -1, currency: session.currency ?? "", destination: typeof intent.transfer_data?.destination === "string" ? intent.transfer_data.destination : intent.transfer_data?.destination?.id ?? "", feeCents: intent.application_fee_amount ?? 0, eventAccount: verifiedEvent.account, eventSource: matchedSecret, invoiceIdMetadata: meta.invoiceId, companyIdMetadata: meta.companyId });
        }
        if (meta.type === "commercial_invoice_payment" && session.payment_status === "paid") {
          const paymentIntentId = typeof session.payment_intent === "string" ? session.payment_intent : (session.payment_intent as any)?.id ?? undefined;
          await ctx.runMutation((internal as any).invoicePaymentInternal.recordException, { sessionId: session.id, paymentIntentId, invoiceIdCandidate: meta.invoiceId, reason: "legacy_checkout_without_attempt", amountCents: session.amount_total ?? undefined, currency: session.currency ?? undefined });
        }
        break;
      }
      case "checkout.session.async_payment_failed":
      case "checkout.session.expired": {
        const session = verifiedEvent.data.object as Stripe.Checkout.Session;
        if (session.metadata?.type === "invoice_payment") {
          const attempt: any = await ctx.runQuery((internal as any).invoicePaymentInternal.getByCheckoutSession, { sessionId: session.id });
          if (attempt) {
            if (!validatePaymentEventAccount(attempt, verifiedEvent.account, matchedSecret) || session.metadata?.invoicePaymentAttemptId !== String(attempt._id)) await ctx.runMutation((internal as any).invoicePaymentInternal.reconcileAttempt, { attemptId: attempt._id, sessionId: session.id, reason: "stripe_event_account_or_identity_mismatch" });
            else await ctx.runMutation((internal as any).invoicePaymentInternal.markUnavailable, { attemptId: attempt._id, status: verifiedEvent.type === "checkout.session.expired" ? "expired" : "failed" });
          }
        }
        break;
      }
      case "account.updated": {
        const account = verifiedEvent.data.object as Stripe.Account;
        if (matchedSecret !== "connect" || verifiedEvent.account !== account.id) break;
        await ctx.runMutation(internal.mutations.companyStripeConnect.syncCompanyStripeConnectStatus, {
          stripeConnectAccountId: account.id,
          observedAt: verifiedEvent.created * 1000,
          ...snapshotFromStripeAccount(account),
        });
        break;
      }
      case "invoice.payment_succeeded":
        break;
      case "invoice.payment_failed":
        if (matchedSecret === "account" && !verifiedEvent.account) {
          const evidence = subscriptionInvoiceEvidence(verifiedEvent.data.object as Stripe.Invoice, verifiedEvent);
          if (evidence) {
            await ctx.runMutation(internal.mutations.billing.recordSubscriptionInvoice, { evidence, communicationAt: verifiedEvent.created * 1000 });
            if (process.env.SCRUB_ENABLE_SUBSCRIPTION_RECONCILIATION_V1 === "true") await ctx.scheduler.runAfter(0,
              internal.actions.billing.reconcileCustomerSubscription, { customerId: evidence.customerId });
          }
        }
        break;
      case "charge.refunded":
      case "charge.dispute.created":
      case "charge.dispute.updated":
      case "charge.dispute.closed": {
        const object = verifiedEvent.data.object as Stripe.Charge | Stripe.Dispute;
        const intent = object.payment_intent;
        await ctx.runMutation((internal as any).invoicePaymentInternal.recordFinancialEvent, { stripeEventId: verifiedEvent.id, eventType: verifiedEvent.type, objectId: object.id, paymentIntentId: typeof intent === "string" ? intent : intent?.id, eventAccount: verifiedEvent.account, source: matchedSecret });
        break;
      }
      case "invoice.voided": {
        const obj = verifiedEvent.data.object as unknown as Record<string, unknown>;
        console.warn(`[STRIPE-WEBHOOK] ${verifiedEvent.type} received — no commission reversal yet`, {
          eventId: verifiedEvent.id,
          objectId: obj.id ?? "unknown",
        });
        break;
      }
      default:
        console.warn(`[STRIPE-WEBHOOK] unhandled event type — ignoring`, {
          eventId: verifiedEvent.id,
          eventType: verifiedEvent.type,
        });
    }
    await ctx.runMutation(
      internal.mutations.billing.completeStripeWebhookEvent,
      { stripeEventId: verifiedEvent.id, now: Date.now() }
    );
  } catch (err: any) {
    await ctx.runMutation(
      internal.mutations.billing.failStripeWebhookEvent,
      { stripeEventId: verifiedEvent.id, now: Date.now() }
    );
    // A verified event that failed processing must return non-2xx so Stripe
    // retries it. The failed claim remains safely replayable.
    console.error(`[STRIPE-WEBHOOK] error processing event — requesting retry`, {
      eventId: verifiedEvent.id,
      eventType: verifiedEvent.type,
      error: err?.message ?? String(err),
    });
    return new Response("Webhook processing failed", { status: 500 });
  }

  return new Response(null, { status: 200 });
});

http.route({
  path: "/stripe/webhook",
  method: "POST",
  handler: stripeWebhook,
});


// Only hashes cross the Convex function boundary. Never put credentials in a path or query.
const hexBytes = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
async function credentialHash(value: string) {
  if (!process.env.TOKEN_PEPPER) throw Error("Unavailable");
  return hexBytes(new Uint8Array(await crypto.subtle.digest("SHA-256",
    new TextEncoder().encode(value + process.env.TOKEN_PEPPER))));
}

http.route({
  path: "/invoice-access", method: "POST",
  handler: httpAction(async (ctx, request) => {
    const origin = new URL(requireAppUrl()).origin;
    const headers = { "Access-Control-Allow-Origin": origin, "Cache-Control": "private, no-store",
      "Content-Type": "application/json", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex" };
    const denied = () => new Response("{}", { status: 403, headers });
    if (!guestEnabled() || request.headers.get("origin") !== origin ||
        !request.headers.get("content-type")?.startsWith("text/plain") ||
        Number(request.headers.get("content-length")) > 256) return denied();
    try {
      const source = request.headers.get("x-forwarded-for")?.split(",").pop()?.trim() || "unknown";
      const enforce = (key: string, limit: number) => ctx.runMutation(internal.rateLimitInternal.enforce,
        { key: "invoice-access:" + key, limit, windowMs: 60000 });
      await enforce("global", 2400);
      await enforce(await credentialHash("source:" + source), 100);
      const match = /^(open|read|pay):([a-f0-9]{64})$/.exec(await request.text());
      if (!match) return denied();
      const [, operation, token] = match;
      if (operation === "open") {
        const guestHash = await credentialHash(token);
        const proof = hexBytes(crypto.getRandomValues(new Uint8Array(32)));
        const invoice = await ctx.runMutation(internal.invoiceDeliveryInternal.exchangeGuest,
          { guestHash, proofHash: await credentialHash("tab:" + proof) });
        return new Response(JSON.stringify({ proof, invoice }), { headers });
      }
      const proofHash = await credentialHash("tab:" + token);
      const invoice = await ctx.runQuery(internal.invoiceDeliveryInternal.readGuest, { proofHash });
      if (operation === "read") return new Response(JSON.stringify({ invoice }), { headers });
      if (!invoice.pay) return new Response("{}", { status: 409, headers });
      try {
        const checkout = await ctx.runAction(internal.invoiceActions.guestCheckout, { proofHash });
        return new Response(JSON.stringify(checkout), { headers });
      } catch { return new Response("{}", { status: 409, headers }); }
    } catch { return denied(); }
  }),
});

export default http;
