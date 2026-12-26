import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";
import { isExternalSideEffectsKillSwitchEnabled } from "./lib/environment";

const crons = cronJobs();
// Convex evaluates this module during deployment. Set this opt-out as a
// preview-only project default so it is present before the first code push.
const previewIsolation = process.env.SCRUB_PREVIEW_DISABLE_RECURRING_JOBS;
if (previewIsolation !== undefined && (previewIsolation !== "true" || !isExternalSideEffectsKillSwitchEnabled())) {
  throw new Error("Preview scheduler isolation requires SCRUB_PREVIEW_DISABLE_RECURRING_JOBS=true and SCRUB_DISABLE_EXTERNAL_SIDE_EFFECTS=true");
}

if (previewIsolation === undefined) {
  crons.interval("residential-recurrence-generation", { minutes: 5 }, internal.residentialSchedules.dispatch, {});
  crons.interval("hub-presence-retention", { minutes: 15 }, internal.adminPresence.prune, {});

  /**
   * Calendar sync tick — runs every 15 minutes.
   *
   * Picks all enabled calendar connections that are due for sync
   * (last synced > 60 minutes ago, or never synced) and schedules
   * a sync action for each, staggered by 2 seconds to avoid burst.
   */
  crons.interval(
    "calendar-sync-tick",
    { minutes: 15 },
    internal.mutations.calendarSync.cronTick
  );

  crons.interval("expired-resource-upload-intents", { minutes: 15 }, (internal as any).mutations.resourceUploadIntents.cleanupExpired);
  crons.interval("expired-walkthrough-media", { minutes: 15 }, internal.walkthroughMedia.cleanup, {});
  crons.interval("expired-microsite-media", { minutes: 15 }, internal.micrositeMedia.cleanup, {});

  crons.interval("operational-email-recovery", { minutes: 5 }, internal.operationalEmailDelivery.recover);

  crons.interval("subscription-notice-reconciliation", { hours: 4 }, internal.actions.subscriptionNotices.scan, {});
  crons.interval("subscription-canonical-reconciliation", { hours: 4 }, internal.actions.billing.reconcileSubscriptions, {});
  crons.interval("subscription-notice-delivery", { minutes: 5 }, internal.subscriptionNotices.tick, {});

  crons.interval("founder-email-delivery", { minutes: 1 }, internal.founderNotifications.tick, {});
}

export default crons;
