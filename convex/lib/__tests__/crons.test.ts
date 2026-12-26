import { afterEach, describe, expect, it, vi } from "vitest";

const expectedSchedules = {
  "residential-recurrence-generation": ["residentialSchedules:dispatch", { type: "interval", minutes: 5 }],
  "hub-presence-retention": ["adminPresence:prune", { type: "interval", minutes: 15 }],
  "calendar-sync-tick": ["mutations/calendarSync:cronTick", { type: "interval", minutes: 15 }],
  "expired-resource-upload-intents": ["mutations/resourceUploadIntents:cleanupExpired", { type: "interval", minutes: 15 }],
  "expired-walkthrough-media": ["walkthroughMedia:cleanup", { type: "interval", minutes: 15 }],
  "expired-microsite-media": ["micrositeMedia:cleanup", { type: "interval", minutes: 15 }],
  "operational-email-recovery": ["operationalEmailDelivery:recover", { type: "interval", minutes: 5 }],
  "subscription-notice-reconciliation": ["actions/subscriptionNotices:scan", { type: "interval", hours: 4 }],
  "subscription-canonical-reconciliation": ["actions/billing:reconcileSubscriptions", { type: "interval", hours: 4 }],
  "subscription-notice-delivery": ["subscriptionNotices:tick", { type: "interval", minutes: 5 }],
  "founder-email-delivery": ["founderNotifications:tick", { type: "interval", minutes: 1 }],
};

async function analyzeCrons(previewOptOut?: string, effectsDisabled?: string) {
  vi.resetModules();
  vi.stubEnv("SCRUB_PREVIEW_DISABLE_RECURRING_JOBS", previewOptOut);
  vi.stubEnv("SCRUB_DISABLE_EXTERNAL_SIDE_EFFECTS", effectsDisabled);
  return (await import("../../crons")).default;
}

afterEach(() => vi.unstubAllEnvs());

describe("recurring job registration", () => {
  it.each([
    ["production", undefined],
    ["shared QA", "true"],
  ])("preserves every registered job and cadence in %s", async (_, effectsDisabled) => {
    const { crons } = await analyzeCrons(undefined, effectsDisabled);
    expect(Object.fromEntries(Object.entries(crons).map(([id, job]) => [id, [job.name, job.schedule]])))
      .toEqual(expectedSchedules);
    expect(Object.values(crons).every(job => JSON.stringify(job.args) === "[{}]")).toBe(true);
  });

  it("exports an empty cron registry at module evaluation for a configured disposable preview", async () => {
    const cronModule = await analyzeCrons("true", "true");
    expect(cronModule.crons).toEqual({});
    expect(cronModule.export()).toBe("{}");
  });

  it.each([
    ["true", undefined],
    ["true", "false"],
    ["false", "true"],
  ])("fails analysis on an inconsistent opt-out (%s, %s)", async (previewOptOut, effectsDisabled) => {
    await expect(analyzeCrons(previewOptOut, effectsDisabled)).rejects.toThrow("Preview scheduler isolation requires");
  });
});
