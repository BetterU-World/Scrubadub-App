import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { convexTest } from "convex-test";
import schema from "../../schema";
import { api, internal } from "../../_generated/api";
import { hashToken } from "../tokens";
import { scheduleApprovedReviewRequest } from "../reviewRequestEligibility";
import { reviewInvitation } from "../reviewInvitation";
const modules = import.meta.glob("../../**/*.ts");
async function seed() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async ({ db }) => {
    const company = await db.insert("companies", {
      name: "Cleaning Co",
      timezone: "UTC",
      subscriptionStatus: "active",
      subscriptionIdentityState: "verified",
    });
    const otherCompany = await db.insert("companies", {
      name: "Other",
      timezone: "UTC",
      subscriptionStatus: "active",
    });
    const owner = await db.insert("users", {
      companyId: company,
      name: "Owner",
      email: "owner@test.dev",
      passwordHash: "unused",
      status: "active",
      role: "owner",
    });
    const manager = await db.insert("users", {
      companyId: company,
      name: "Manager",
      email: "manager@test.dev",
      passwordHash: "unused",
      status: "active",
      role: "manager",
      canManageSalesAndCommercial: true,
    });
    const foreignOwner = await db.insert("users", {
      companyId: otherCompany,
      name: "Other",
      email: "foreign@test.dev",
      passwordHash: "unused",
      status: "active",
      role: "owner",
    });
    const client = await db.insert("clientUsers", {
      email: "client@test.dev",
      displayName: "Private Customer",
      passwordHash: "unused",
      status: "active",
      createdAt: 1,
      updatedAt: 1,
    });
    const stranger = await db.insert("clientUsers", {
      email: "other@test.dev",
      displayName: "Other customer",
      passwordHash: "unused",
      status: "active",
      createdAt: 1,
      updatedAt: 1,
    });
    for (const [principal, token, isClient] of [
      [owner, "owner", false],
      [manager, "manager", false],
      [foreignOwner, "foreign", false],
      [client, "client", true],
      [stranger, "stranger", true],
    ] as const) {
      const now = Date.now();
      await db.insert("authSessions", {
        principalType: isClient ? "client" : "staff",
        ...(isClient
          ? { clientUserId: principal as typeof client }
          : { userId: principal as typeof owner }),
        tokenHash: hashToken(token),
        version: 1,
        createdAt: now,
        lastUsedAt: now,
        expiresAt: now + 600000,
        idleExpiresAt: now + 600000,
      });
    }
    const relationship = await db.insert("clientRelationships", {
      companyId: company,
      clientUserId: client,
      displayName: "Private Customer",
      clientType: "residential",
      status: "active",
      createdAt: 1,
      updatedAt: 1,
    });
    const foreignRelationship = await db.insert("clientRelationships", {
      companyId: otherCompany,
      clientUserId: stranger,
      displayName: "Other",
      clientType: "residential",
      status: "active",
      createdAt: 1,
      updatedAt: 1,
    });
    const property = await db.insert("properties", {
      companyId: company,
      clientRelationshipId: relationship,
      name: "Private Home",
      address: "Private address",
      type: "residential",
      amenities: [],
      active: true,
    });
    const jobBase = {
      companyId: company,
      clientRelationshipId: relationship,
      propertyId: property,
      cleanerIds: [],
      type: "standard" as const,
      status: "approved" as const,
      scheduledDate: "2026-12-01",
      durationMinutes: 60,
      reworkCount: 0,
      approvedAt: 10,
      completedAt: 9,
    };
    const job = await db.insert("jobs", jobBase);
    const nextJob = await db.insert("jobs", {
      ...jobBase,
      scheduledDate: "2026-12-02",
    });
    const site = await db.insert("companySites", {
      companyId: company,
      slug: "cleaning-co",
      templateId: "A",
      brandName: "Cleaning Brand",
      bio: "Cleaning",
      serviceArea: "Here",
      isPublished: false,
    });
    const request = await db.insert("clientRequests", {
      companyId: company,
      status: "new",
      createdAt: 1,
      requesterName: "Private Customer",
      requesterEmail: "private@test.dev",
      propertySnapshot: { address: "Private home" },
      source: "manual",
      portalToken: "a".repeat(40),
      portalEnabled: true,
    });
    return {
      company,
      otherCompany,
      owner,
      manager,
      foreignOwner,
      client,
      stranger,
      relationship,
      foreignRelationship,
      property,
      job,
      nextJob,
      site,
      request,
    };
  });
  return { t, ...ids };
}

const dashboard = (f: Awaited<ReturnType<typeof seed>>) =>
  f.t.query(api.reviewRequests.dashboard, { sessionToken: "owner" });
async function enabled() {
  const f = await seed();
  await f.t.mutation(api.reviews.setCollectionEnabled, {
    sessionToken: "owner",
    enabled: true,
  });
  return f;
}
async function manual(
  f: Awaited<ReturnType<typeof seed>>,
  extra: Record<string, unknown> = {},
) {
  const data = await dashboard(f);
  const a = data.candidates.find((c) => c.jobId === f.job)!;
  return f.t.mutation(api.reviewRequests.requestManual, {
    sessionToken: "owner",
    relationshipId: f.relationship,
    jobId: f.job,
    language: "en",
    requestKey: "a".repeat(32),
    expectedEmail: a?.email ?? "client@test.dev",
    expectedDestination:
      a?.destination ?? "/client/services?reviewJob=" + f.job,
    expectedCompanyName: a?.companyName ?? "Cleaning Co",
    confirmed: true,
    ...extra,
  });
}
async function settings(
  f: Awaited<ReturnType<typeof seed>>,
  enabled = true,
  delayHours: 0 | 24 | 48 = 24,
) {
  await f.t.mutation(api.reviewRequests.saveSettings, {
    sessionToken: "owner",
    enabled,
    delayHours,
  });
}
async function approval(f: Awaited<ReturnType<typeof seed>>, jobId = f.job) {
  await f.t.run(async (ctx) => {
    await ctx.db.patch(jobId, { approvedAt: Date.now() });
    await scheduleApprovedReviewRequest(ctx, jobId);
  });
}
const rows = (f: Awaited<ReturnType<typeof seed>>) =>
  f.t.run(({ db }) => db.query("reviewRequests").collect());
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});
describe("review invitation foundation", () => {
  it("is default off and publicly inaccessible; owner-only settings, request/history and retry", async () => {
    const f = await enabled();
    const data = await dashboard(f);
    expect(data.enabled).toBe(false);
    expect(data.delayHours).toBe(24);
    expect(data.deliveryBlocker).toBe("communication_foundation_required");
    for (const sessionToken of ["manager", "client", "bad"]) {
      await expect(
        f.t.query(api.reviewRequests.dashboard, { sessionToken }),
      ).rejects.toThrow();
      await expect(
        f.t.mutation(api.reviewRequests.saveSettings, {
          sessionToken,
          enabled: true,
          delayHours: 24,
        }),
      ).rejects.toThrow();
      await expect(manual(f, { sessionToken })).rejects.toThrow();
    }
    await approval(f);
    expect(await rows(f)).toHaveLength(0);
  });
  it("requires explicit confirmation and exact recipient/company/destination revalidation", async () => {
    const f = await enabled();
    await expect(manual(f, { confirmed: false })).rejects.toThrow(
      /confirmation/,
    );
    for (const change of [
      { expectedEmail: "unrelated@test.dev" },
      { expectedDestination: "https://evil.test" },
      { expectedCompanyName: "Other company" },
      { relationshipId: f.foreignRelationship },
    ])
      await expect(manual(f, change)).rejects.toThrow();
    expect(await rows(f)).toHaveLength(0);
  });
  it("prepares once across concurrent uncertain manual retries; never claims enqueue means sent", async () => {
    const f = await enabled();
    const results = await Promise.all([manual(f), manual(f), manual(f)]);
    expect(new Set(results.map((r) => r.requestId)).size).toBe(1);
    const [r] = await rows(f);
    expect(r.sentAt).toBeUndefined();
    expect(r.providerIdempotencyKey).toBe("scrub-review-request/" + r._id);
    await f.t.mutation(internal.reviewRequests.dispatch, { requestId: r._id });
    expect((await rows(f))[0]).toMatchObject({
      status: "failed",
      failureReason: "communication_foundation_required",
    });
    await expect(manual(f, { language: "es" })).rejects.toThrow(
      /already exists/,
    );
    await expect(
      f.t.mutation(api.reviewRequests.retry, {
        sessionToken: "owner",
        requestId: r._id,
      }),
    ).rejects.toThrow(/blocked/);
    await f.t.mutation(internal.reviewRequests.dispatch, { requestId: r._id });
    expect(await rows(f)).toHaveLength(1);
  });
  it("isolates owner history and cancel/retry between companies", async () => {
    const f = await enabled();
    const r = await manual(f);
    expect(
      (
        await f.t.query(api.reviewRequests.dashboard, {
          sessionToken: "foreign",
        })
      ).history,
    ).toEqual([]);
    for (const fn of [api.reviewRequests.cancel, api.reviewRequests.retry])
      await expect(
        f.t.mutation(fn, { sessionToken: "foreign", requestId: r.requestId }),
      ).rejects.toThrow(/unavailable/);
  });
  it.each(["inactive", "archived"] as const)(
    "rejects %s relationships",
    async (status) => {
      const f = await enabled();
      await f.t.run(({ db }) => db.patch(f.relationship, { status }));
      await expect(manual(f)).rejects.toThrow();
    },
  );
  it.each(["disabled", "pending"] as const)(
    "rejects %s portal recipients without falling back to their email",
    async (status) => {
      const f = await enabled();
      await f.t.run(({ db }) => db.patch(f.client, { status }));
      expect((await dashboard(f)).candidates).toHaveLength(0);
      await expect(manual(f)).rejects.toThrow();
    },
  );
  it("rejects ambiguous contact email, missing login and moved service authority", async () => {
    const f = await enabled();
    await f.t.run(({ db }) =>
      db.patch(f.relationship, { email: "different@test.dev" }),
    );
    expect((await dashboard(f)).candidates).toHaveLength(0);
    await f.t.run(async ({ db }) => {
      await db.patch(f.relationship, { email: undefined });
      await db.patch(f.client, { passwordHash: undefined });
    });
    expect((await dashboard(f)).candidates).toHaveLength(0);
    await f.t.run(async ({ db }) => {
      await db.patch(f.client, { passwordHash: "unused" });
      await db.patch(f.property, {
        clientRelationshipId: f.foreignRelationship,
      });
    });
    expect((await dashboard(f)).candidates.some((c) => c.jobId === f.job)).toBe(
      false,
    );
  });
  it("supports only explicit relationship email for general nonportal customers, with no inferred verification or completion", async () => {
    const f = await enabled();
    await f.t.run(({ db }) =>
      db.patch(f.relationship, {
        clientUserId: undefined,
        email: "general@test.dev",
      }),
    );
    const a = (await dashboard(f)).candidates[0];
    expect(a.jobId).toBeUndefined();
    expect(a.destination).toMatch(/^\/c\/review\/[a-f0-9]{40}$/);
    const input = {
      sessionToken: "owner",
      relationshipId: f.relationship,
      language: "es" as const,
      requestKey: "g".repeat(32),
      expectedEmail: a.email,
      expectedDestination: a.destination,
      expectedCompanyName: a.companyName,
      confirmed: true,
    };
    await f.t.mutation(api.reviewRequests.requestManual, input);
    await expect(
      f.t.mutation(api.reviewRequests.requestManual, {
        ...input,
        requestKey: "h".repeat(32),
      }),
    ).rejects.toThrow(/already prepared/);
    expect((await rows(f))[0].feedbackId).toBeUndefined();
  });
  it("blocks disabled collection for portal and general invitations and cancels queued requests", async () => {
    const f = await enabled();
    const r = await manual(f);
    await f.t.mutation(api.reviews.setCollectionEnabled, {
      sessionToken: "owner",
      enabled: false,
    });
    await expect(manual(f)).rejects.toThrow();
    await f.t.mutation(internal.reviewRequests.dispatch, {
      requestId: r.requestId,
    });
    expect((await rows(f))[0].status).toBe("cancelled");
  });
  it("rejects subscription ineligibility at request and dispatch", async () => {
    const f = await enabled();
    const r = await manual(f);
    vi.stubEnv("SCRUB_ENFORCE_SUBSCRIPTION_GATING", "true");
    await f.t.run(({ db }) =>
      db.patch(f.company, { subscriptionStatus: "cancelled" } as any),
    );
    await expect(manual(f)).rejects.toThrow();
    await f.t.mutation(internal.reviewRequests.dispatch, {
      requestId: r.requestId,
    });
    expect((await rows(f))[0].status).toBe("cancelled");
  });
  it.each([0, 24, 48] as const)(
    "schedules %sh after new approval, excludes history and duplicate approval replay",
    async (hours) => {
      const f = await enabled();
      await settings(f, true, hours);
      await f.t.run((ctx) => scheduleApprovedReviewRequest(ctx, f.job));
      expect(await rows(f)).toHaveLength(0);
      const now = Date.now();
      await approval(f);
      await approval(f);
      const [r] = await rows(f);
      expect(await rows(f)).toHaveLength(1);
      expect(r.scheduledAt).toBeGreaterThanOrEqual(now + hours * 3600000);
      expect(r.source).toBe("automatic");
      await f.t.mutation(internal.reviewRequests.dispatch, {
        requestId: r._id,
      });
      expect((await rows(f))[0].status).toBe(
        hours === 0 ? "failed" : "scheduled",
      );
    },
  );
  it("reserves 90-day automatic cooldown under concurrent different occurrence approvals", async () => {
    const f = await enabled();
    await settings(f);
    await Promise.all([approval(f, f.job), approval(f, f.nextJob)]);
    expect(await rows(f)).toHaveLength(1);
    await f.t.run(async (ctx) => {
      const [r] = await ctx.db.query("reviewRequests").collect();
      await ctx.db.patch(r._id, {
        requestedAt: Date.now() - 90 * 86400000 - 1,
      });
    });
    const existing = (await rows(f))[0];
    await approval(f, existing.jobId === f.job ? f.nextJob : f.job);
    expect(await rows(f)).toHaveLength(2);
  });
  it("disable/re-enable fences pending work and does not restore it", async () => {
    const f = await enabled();
    await settings(f, true, 0);
    await approval(f);
    const [r] = await rows(f);
    await settings(f, false);
    await settings(f, true, 0);
    await f.t.mutation(internal.reviewRequests.dispatch, { requestId: r._id });
    expect((await rows(f))[0]).toMatchObject({
      status: "cancelled",
      failureReason: "automation_disabled",
    });
    await f.t.mutation(internal.reviewRequests.cancelDisabled, {
      companyId: f.company,
      generation: r.generation! + 1,
    });
    expect((await rows(f))[0].sentAt).toBeUndefined();
  });
  it.each(["email", "status", "relationship"])(
    "cancels when recipient %s changes before dispatch",
    async (kind) => {
      const f = await enabled();
      const r = await manual(f);
      await f.t.run(async ({ db }) => {
        if (kind === "email")
          await db.patch(f.client, { email: "new@test.dev" });
        else if (kind === "status")
          await db.patch(f.client, { status: "disabled" });
        else
          await db.patch(f.job, {
            clientRelationshipId: f.foreignRelationship,
          });
      });
      await f.t.mutation(internal.reviewRequests.dispatch, {
        requestId: r.requestId,
      });
      expect((await rows(f))[0].status).toBe("cancelled");
    },
  );
  it("links only authenticated service completion, cancels pending invitation and never changes publication consent", async () => {
    const f = await enabled();
    const r = await manual(f);
    await f.t.mutation(api.reviews.submitService, {
      sessionToken: "client",
      clientUserId: f.client,
      jobId: f.job,
      rating: 4,
      publicationConsent: false,
    });
    const [row] = await rows(f);
    expect(row.feedbackId).toBeTruthy();
    expect(row.status).toBe("cancelled");
    const feedback = await f.t.run(({ db }) => db.get(row.feedbackId!));
    expect(feedback?.publicationConsent).toBe(false);
    expect(feedback?.featuredOnSite).not.toBe(true);
    await expect(manual(f)).rejects.toThrow();
    await f.t.mutation(internal.reviewRequests.dispatch, {
      requestId: r.requestId,
    });
    expect((await rows(f))[0].sentAt).toBeUndefined();
  });
  it("keeps original shared-job attribution and excludes copied/incomplete handoffs", async () => {
    const f = await enabled();
    const share = await f.t.run(({ db }) =>
      db.insert("sharedJobs", {
        originalJobId: f.nextJob,
        copiedJobId: f.job,
        fromCompanyId: f.company,
        toCompanyId: f.otherCompany,
        sharePackage: false,
        status: "completed",
      }),
    );
    let candidates = (await dashboard(f)).candidates;
    expect(candidates.some((c) => c.jobId === f.job)).toBe(false);
    expect(candidates.some((c) => c.jobId === f.nextJob)).toBe(true);
    await f.t.run(({ db }) => db.patch(share, { status: "in_progress" }));
    expect(
      (await dashboard(f)).candidates.some((c) => c.jobId === f.nextJob),
    ).toBe(false);
  });
  it("triggers from actual final owner form approval, not submit or approval replay", async () => {
    const f = await enabled();
    await settings(f);
    const formId = await f.t.run(async ({ db }) => {
      await db.patch(f.job, { status: "submitted", approvedAt: undefined });
      return db.insert("forms", {
        jobId: f.job,
        companyId: f.company,
        cleanerId: f.owner,
        status: "submitted",
      });
    });
    expect(await rows(f)).toHaveLength(0);
    await f.t.mutation(api.mutations.forms.approve, {
      formId,
      sessionToken: "owner",
    });
    expect(await rows(f)).toHaveLength(1);
    await f.t.mutation(api.mutations.forms.approve, {
      formId,
      sessionToken: "owner",
    });
    expect(await rows(f)).toHaveLength(1);
  });
  it("builds distinct EN/ES honest optional invitations without private operational data", () => {
    for (const language of ["en", "es"] as const) {
      const content = reviewInvitation({
        companyName: "Cleaning\r\nCo",
        language,
        destination: "/c/review/" + "a".repeat(40),
      });
      expect(content.subject).not.toMatch(/[\r\n]/);
      expect(content.text).toMatch(/optional|opcional/);
      expect(content.text).not.toMatch(/address|worker|positive|5.star/);
    }
    expect(() =>
      reviewInvitation({
        companyName: "Co",
        language: "en",
        destination: "https://evil.test",
      }),
    ).toThrow();
  });
});
describe("approval boundary and communication block", () => {
  it("never invokes the platform email transport, including with flags or dispatcher replay", async () => {
    const f = await enabled();
    const transport = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(Error("Real network forbidden"));
    try {
      vi.stubEnv("SCRUB_ENABLE_REVIEW_REQUEST_DELIVERY", "true");
      const result = await manual(f);
      await f.t.mutation(internal.reviewRequests.dispatch, {
        requestId: result.requestId,
      });
      await f.t.mutation(internal.reviewRequests.dispatch, {
        requestId: result.requestId,
      });
      expect(transport).not.toHaveBeenCalled();
      expect((await rows(f))[0]).toMatchObject({
        status: "failed",
        failureReason: "communication_foundation_required",
      });
      expect((await rows(f))[0].providerMessageId).toBeUndefined();
    } finally {
      transport.mockRestore();
    }
  });
  it("does not auto schedule a manager approval", async () => {
    const f = await enabled();
    await settings(f);
    const formId = await f.t.run(async ({ db }) => {
      await db.patch(f.manager, { canApproveForms: true });
      await db.patch(f.job, { status: "submitted", approvedAt: undefined });
      return db.insert("forms", {
        jobId: f.job,
        companyId: f.company,
        cleanerId: f.owner,
        status: "submitted",
      });
    });
    await f.t.mutation(api.mutations.forms.approve, {
      formId,
      sessionToken: "manager",
    });
    expect(await rows(f)).toHaveLength(0);
  });
  it("schedules owner self-completion only after the job becomes approved", async () => {
    const f = await enabled();
    await settings(f);
    await f.t.run(({ db }) =>
      db.patch(f.job, {
        status: "in_progress",
        approvedAt: undefined,
        assignedManagerId: f.owner,
      }),
    );
    await f.t.mutation(api.mutations.jobs.ownerCompleteJob, {
      jobId: f.job,
      userId: f.owner,
      sessionToken: "owner",
      performedWorkerIds: [f.owner],
    });
    expect(await rows(f)).toHaveLength(1);
  });
  it("shares automatic cooldown across multiple relationships for the same customer", async () => {
    const f = await enabled();
    await settings(f);
    await approval(f);
    await f.t.run(async ({ db }) => {
      const relation = await db.get(f.relationship);
      const { _id, _creationTime, ...fields } = relation!;
      const relationship = await db.insert("clientRelationships", fields);
      const property = await db.get(f.property);
      const { _id: p, _creationTime: c, ...location } = property!;
      const newProperty = await db.insert("properties", {
        ...location,
        clientRelationshipId: relationship,
      });
      await db.patch(f.nextJob, {
        clientRelationshipId: relationship,
        propertyId: newProperty,
      });
    });
    await approval(f, f.nextJob);
    expect(await rows(f)).toHaveLength(1);
  });
  it("cancels an explicit manual cancellation before dispatch without sending", async () => {
    const f = await enabled();
    const result = await manual(f);
    await f.t.mutation(api.reviewRequests.cancel, {
      sessionToken: "owner",
      requestId: result.requestId,
    });
    await f.t.mutation(internal.reviewRequests.dispatch, {
      requestId: result.requestId,
    });
    expect((await rows(f))[0]).toMatchObject({
      status: "cancelled",
      failureReason: "owner_cancelled",
    });
  });
});
