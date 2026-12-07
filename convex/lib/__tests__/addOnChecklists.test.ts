import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import * as constants from "../constants";
import { convexTest } from "convex-test";
import schema from "../../schema";
import { api } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import type { ChecklistEdit } from "../checklistDefinitionModel";
import {
  captureJobRequirements,
  readCapturedRequirements,
  resolveExecutionRequirements,
  storeRequirementBody,
} from "../executionRequirements";
import { ensureJobExecutionForm } from "../jobExecutionForm";
import { groupExecutionSections } from "../checklistTaskPolicies";

const modules = import.meta.glob("../../**/*.ts");
function content(label = "Original requirement"): ChecklistEdit {
  return {
    name: "Private company catalog name",
    purpose: "execution",
    applicability: { jobTypes: ["standard"], propertyTypes: ["office"] },
    sections: [
      {
        key: null,
        label: "Work",
        tasks: [
          {
            key: null,
            label,
            instructions: "Operational instruction",
            completionRequired: false,
            photoRequired: true,
            notesAllowed: false,
          },
        ],
      },
    ],
  };
}
async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const company = await ctx.db.insert("companies", {
      name: "A",
      timezone: "UTC",
      subscriptionStatus: "active",
    });
    const foreign = await ctx.db.insert("companies", {
      name: "B",
      timezone: "UTC",
      subscriptionStatus: "active",
    });
    const users = {} as Record<
      "owner" | "manager" | "limited" | "worker" | "foreign",
      Id<"users">
    >;
    for (const name of [
      "owner",
      "manager",
      "limited",
      "worker",
      "foreign",
    ] as const) {
      const userId = await ctx.db.insert("users", {
        companyId: name === "foreign" ? foreign : company,
        name,
        email: "",
        passwordHash: "unused",
        status: "active",
        role:
          name === "worker"
            ? "cleaner"
            : name === "manager" || name === "limited"
              ? "manager"
              : "owner",
        canManageBusinessConfiguration: name === "manager",
        canManageSchedule: name === "manager",
      });
      users[name] = userId;
      await ctx.db.insert("authSessions", {
        principalType: "staff",
        userId,
        version: 1,
        tokenHash: createHash("sha256")
          .update(name + process.env.TOKEN_PEPPER)
          .digest("hex"),
        createdAt: Date.now(),
        lastUsedAt: Date.now(),
        expiresAt: Date.now() + 3600000,
        idleExpiresAt: Date.now() + 3600000,
      });
    }
    const property = await ctx.db.insert("properties", {
      companyId: company,
      name: "Office",
      address: "Test",
      type: "office",
      active: true,
      amenities: [],
    });
    const otherProperty = await ctx.db.insert("properties", {
      companyId: company,
      name: "Office 2",
      address: "Test",
      type: "office",
      active: true,
      amenities: [],
    });
    return { company, foreign, users, property, otherProperty };
  });
  const auth = (who = "owner") => ({ sessionToken: who });
  const propertyArgs = (who = "owner") => ({
    ...auth(who),
    propertyId: ids.property,
    jobType: "standard" as const,
  });
  const create = (value = content()) =>
    t.mutation(api.mutations.checklistDefinitions.create, {
      ...auth(),
      content: value,
    });
  const bind = (definitionId: Id<"checklistDefinitions"> | null) =>
    t.mutation(api.mutations.checklistDefinitions.setDefault, {
      ...auth(),
      definitionId,
      jobType: "standard",
      propertyType: "office",
    });
  const job = async (overrides: Partial<Doc<"jobs">> = {}, captured = true) =>
    t.run(async (ctx) => {
      const id = await ctx.db.insert("jobs", {
        companyId: ids.company,
        propertyId: ids.property,
        cleanerIds: [],
        type: "standard",
        status: "scheduled",
        scheduledDate: "2099-01-01",
        durationMinutes: 60,
        reworkCount: 0,
        ...overrides,
      });
      if (captured) await captureJobRequirements(ctx, id);
      return id;
    });
  const captured = (jobId: Id<"jobs">) =>
    t.run(async (ctx) =>
      readCapturedRequirements(ctx, (await ctx.db.get(jobId))!),
    );
  const materialize = (jobId: Id<"jobs">) =>
    t.run(async (ctx) =>
      ensureJobExecutionForm(ctx, (await ctx.db.get(jobId))!, ids.users.worker),
    );
  const items = (formId: Id<"forms">) =>
    t.run((ctx) =>
      ctx.db
        .query("formItems")
        .withIndex("by_formId", (q) => q.eq("formId", formId))
        .collect(),
    );
  const refresh = async (
    jobId: Id<"jobs">,
    who = "owner",
    requestId = "refresh-request-0001",
  ) => {
    const current = await t.run((ctx) => ctx.db.get(jobId));
    return t.mutation(api.jobRequirements.refresh, {
      ...auth(who),
      jobId,
      expectedSnapshotId: current?.executionSnapshotId ?? null,
      requestId,
    });
  };
  return {
    t,
    ...ids,
    auth,
    propertyArgs,
    create,
    bind,
    job,
    captured,
    materialize,
    items,
    refresh,
  };
}

type S = Awaited<ReturnType<typeof setup>>;
async function catalog(s: S, name = "Oven", companyId = s.company) {
  return s.t.run((ctx) =>
    ctx.db.insert("companyAddOns", {
      companyId,
      name,
      pricingMethod: "per_unit",
      priceCents: 2000,
      unitLabel: "unit",
      isActive: true,
      isPublic: true,
      displayOrder: 0,
      createdByUserId: s.users.owner,
      createdAt: 1,
      updatedAt: 1,
    }),
  );
}
function mini(label = "Mini task"): ChecklistEdit {
  return { ...content(label), purpose: "add_on" };
}
async function saveMini(
  s: S,
  addOnId: Id<"companyAddOns">,
  value = mini(),
  actor = "owner",
) {
  return s.t.mutation(api.addOnChecklists.save, {
    ...s.auth(actor),
    addOnId,
    expectedDefinitionId: null,
    expectedRevisionId: null,
    content: value,
  });
}
function selected(id: Id<"companyAddOns">, key = "line-1", quantity = 10) {
  return {
    sourceCompanyAddOnId: id,
    snapshotId: key,
    name: "Frozen purchased add-on",
    quantity,
    unitLabel: "unit",
  };
}
async function newJob(
  s: S,
  lines: NonNullable<Doc<"jobs">["requiredAddOnSnapshots"]> = [],
) {
  return s.job({ requiredAddOnSnapshots: lines });
}
async function configure(s: S, name = "Oven", value = mini()) {
  const id = await catalog(s, name);
  return { id, ...(await saveMini(s, id, value)) };
}
const getArgs = (s: S, id: Id<"companyAddOns">) => ({
  ...s.auth(),
  addOnId: id,
});

describe("optional add-on configuration", () => {
  it("opens read-only, explicitly saves and removes, with independent commercial version", async () => {
    const s = await setup(),
      id = await catalog(s);
    const before = await s.t.run((ctx) => ctx.db.get(id));
    expect(
      (await s.t.query(api.addOnChecklists.get, getArgs(s, id))).revision,
    ).toBeNull();
    expect(await s.t.run((ctx) => ctx.db.get(id))).toEqual(before);
    const result = await saveMini(s, id, mini(), "manager");
    expect(
      (await s.t.query(api.addOnChecklists.get, getArgs(s, id))).revision
        ?.purpose,
    ).toBe("add_on");
    expect((await s.t.run((ctx) => ctx.db.get(id)))?.updatedAt).toBe(
      before?.updatedAt,
    );
    await s.t.mutation(api.addOnChecklists.bind, {
      ...getArgs(s, id),
      expectedDefinitionId: result.definitionId,
      expectedRevisionId: result.revisionId,
      definitionId: null,
    });
    expect(
      (await s.t.query(api.addOnChecklists.get, getArgs(s, id))).revision,
    ).toBeNull();
    expect(
      await s.t.run((ctx) => ctx.db.get(result.revisionId)),
    ).not.toBeNull();
  });
  it.each(["worker", "limited", "foreign"])(
    "rejects %s configuration",
    async (actor) => {
      const s = await setup(),
        id = await catalog(s);
      await expect(saveMini(s, id, mini(), actor)).rejects.toThrow();
      await expect(
        s.t.query(api.addOnChecklists.get, { ...s.auth(actor), addOnId: id }),
      ).rejects.toThrow();
    },
  );
  it("rejects wrong purposes, foreign/archive bindings, stale revisions and stale association edits", async () => {
    const s = await setup(),
      id = await catalog(s),
      foreign = await catalog(s, "Foreign", s.foreign);
    await expect(saveMini(s, id, content())).rejects.toThrow("add-on");
    await expect(saveMini(s, foreign)).rejects.toThrow("denied");
    const first = await saveMini(s, id);
    await expect(saveMini(s, id)).rejects.toThrow("revision changed");
    const wrong = await s.create();
    await expect(
      s.t.mutation(api.addOnChecklists.bind, {
        ...getArgs(s, id),
        expectedDefinitionId: first.definitionId,
        expectedRevisionId: first.revisionId,
        definitionId: wrong.definitionId,
      }),
    ).rejects.toThrow("active add-on");
    await s.t.mutation(api.mutations.checklistDefinitions.archive, {
      ...s.auth(),
      definitionId: first.definitionId,
    });
    const other = await catalog(s, "Other");
    await expect(
      s.t.mutation(api.addOnChecklists.bind, {
        ...getArgs(s, other),
        expectedDefinitionId: null,
        expectedRevisionId: null,
        definitionId: first.definitionId,
      }),
    ).rejects.toThrow();
    await s.t.run((ctx) => ctx.db.patch(id, { isActive: false }));
    await expect(
      s.t.mutation(api.addOnChecklists.bind, {
        ...getArgs(s, id),
        expectedDefinitionId: first.definitionId,
        expectedRevisionId: first.revisionId,
        definitionId: null,
      }),
    ).rejects.toThrow("activate");
  });
  it("does not leak add-on definitions into ordinary default candidates", async () => {
    const s = await setup();
    await configure(s);
    const page = await s.t.query(
      api.queries.checklistDefinitions.defaultCandidates,
      {
        ...s.auth(),
        jobType: "standard",
        propertyType: "office",
        search: "",
        paginationOpts: { cursor: null, numItems: 50 },
      },
    );
    expect(page.page).toEqual([]);
  });
});

describe("frozen operational composition", () => {
  it.each(["system", "company", "property"])(
    "supplements the %s base; quantity does not multiply tasks",
    async (source) => {
      const s = await setup();
      if (source !== "system") {
        const base = await s.create();
        await s.bind(base.definitionId);
        if (source === "property")
          await s.t.mutation(api.propertyStandards.customize, s.propertyArgs());
      }
      const configured = await configure(s),
        unselected = await configure(s, "Unselected", mini("Not selected")),
        plain = await catalog(s, "No checklist");
      const before = await s.captured(await newJob(s));
      const job = await newJob(s, [
        selected(configured.id),
        selected(plain, "plain"),
      ]);
      const captured = await s.captured(job);
      expect(captured?.snapshot.source).toBe(source);
      expect(captured!.sections.length).toBe(before!.sections.length + 1);
      expect(captured!.sections.at(-1)?.tasks).toHaveLength(1);
      expect(captured!.sections.at(-1)?.addOn).toMatchObject({
        quantity: 10,
        name: "Frozen purchased add-on",
      });
      expect(JSON.stringify(captured)).not.toContain("Not selected");
      expect(unselected.id).not.toBe(configured.id);
      expect((await s.items(await s.materialize(job))).at(-1)).toMatchObject({
        itemName: "Mini task",
        photoRequired: true,
        addOn: { quantity: 10 },
      });
    },
  );
  it("namespaces identical labels and shared definitions by distinct durable selected lines", async () => {
    const s = await setup(),
      first = await configure(s),
      second = await catalog(s, "Second");
    await s.t.mutation(api.addOnChecklists.bind, {
      ...getArgs(s, second),
      expectedDefinitionId: null,
      expectedRevisionId: null,
      definitionId: first.definitionId,
    });
    const captured = await s.captured(
      await newJob(s, [
        selected(first.id, "a"),
        selected(second, "b"),
        selected(first.id, "c"),
      ]),
    );
    const addon = captured!.sections.filter((section) => section.addOn);
    expect(addon).toHaveLength(3);
    expect(new Set(addon.map((section) => section.key)).size).toBe(3);
    expect(new Set(addon.map((section) => section.tasks[0].key)).size).toBe(3);
    expect(addon.map((section) => section.addOn?.lineKey)).toEqual([
      "a",
      "b",
      "c",
    ]);
  });
  it("freezes revisions, detects add-on-only refresh and does not adopt financial lines", async () => {
    const s = await setup(),
      first = await configure(s),
      windows = await configure(s, "Windows", mini("Windows task"));
    const job = await newJob(s, [selected(first.id)]),
      before = await s.captured(job);
    const unchanged = await s.t.query(api.jobRequirements.previewRefresh, {
      ...s.auth(),
      jobId: job,
      refreshMinute: 1,
    });
    expect(unchanged.differs).toBe(false);
    const old = (await s.t.query(api.addOnChecklists.get, getArgs(s, first.id)))
      .revision!;
    await s.t.mutation(api.addOnChecklists.save, {
      ...getArgs(s, first.id),
      expectedDefinitionId: first.definitionId,
      expectedRevisionId: old._id,
      content: {
        ...mini(),
        sections: old.sections.map((section) => ({
          ...section,
          tasks: section.tasks.map((task) => ({
            ...task,
            label: "Revised Oven task",
          })),
        })),
      },
    });
    expect(await s.captured(job)).toEqual(before);
    expect(
      (await s.captured(await newJob(s, [selected(first.id)])))!.sections.at(-1)
        ?.tasks[0].label,
    ).toBe("Revised Oven task");
    await s.t.run((ctx) =>
      ctx.db.patch(job, {
        customerPricingSnapshot: {
          baseChargeCents: 10000,
          addOns: [
            {
              snapshotId: "detached",
              name: "Windows",
              quantity: 10,
              amountCents: 5000,
            },
          ],
          totalCents: 15000,
          currency: "usd",
          createdAt: 1,
        },
      }),
    );
    const preview = await s.t.query(api.jobRequirements.previewRefresh, {
      ...s.auth(),
      jobId: job,
      refreshMinute: 1,
    });
    expect(preview.differs).toBe(true);
    expect(
      preview.applicable?.referenceRevisions.some(
        (row) => row.revisionId === old._id,
      ),
    ).toBe(false);
    await s.t.mutation(api.jobRequirements.refresh, {
      ...s.auth(),
      jobId: job,
      expectedSnapshotId: before!.snapshot._id,
      expectedApplicableVersion: preview.applicable!.version,
      requestId: "addon-refresh-0001",
    });
    expect(JSON.stringify(await s.captured(job))).not.toContain("Windows task");
    expect(windows.id).not.toBe(first.id);
    const form = await s.materialize(job);
    await s.t.mutation(api.mutations.checklistDefinitions.archive, {
      ...s.auth(),
      definitionId: first.definitionId,
    });
    expect(await s.materialize(job)).toBe(form);
    expect((await s.items(form)).at(-1)?.itemName).toBe("Revised Oven task");
  });
  it("rejects aggregate overflow atomically and never guesses detached identities", async () => {
    const s = await setup(),
      value = mini();
    value.sections[0].tasks = Array.from({ length: 1100 }, (_, i) => ({
      ...value.sections[0].tasks[0],
      key: null,
      label: "Task " + i,
    }));
    const first = await configure(s, "Large", value);
    await expect(
      newJob(s, [selected(first.id, "a"), selected(first.id, "b")]),
    ).rejects.toThrow("safe limits");
    const job = await newJob(s, [
      { snapshotId: "detached", name: "Large", quantity: 10 },
    ]);
    expect(
      (await s.captured(job))!.sections.some((section) => section.addOn),
    ).toBe(false);
  });
  it("transfers frozen composed sections without private config IDs and isolates Fast Mode evidence", async () => {
    const s = await setup(),
      first = await configure(s);
    const job = await newJob(s, [selected(first.id)]);
    await s.t.run((ctx) =>
      ctx.db.insert("ownerConnections", {
        companyAId: s.company,
        companyBId: s.foreign,
        status: "active",
        createdAt: 1,
      }),
    );
    const shared = await s.t.mutation(api.mutations.partners.shareJob, {
      ...s.auth(),
      jobId: job,
      toCompanyId: s.foreign,
      sharePackage: false,
    });
    await s.t.mutation(api.mutations.partners.acceptSharedJob, {
      ...s.auth("foreign"),
      sharedJobId: shared.sharedJobId,
    });
    const captured = await s.captured(shared.copiedJobId);
    expect(captured?.sections.at(-1)?.addOn?.quantity).toBe(10);
    expect(captured?.snapshot.addOnRevisions).toBeUndefined();
    expect(JSON.stringify(captured)).not.toContain(first.definitionId);
    await s.t.run(async (ctx) => {
      await ctx.db.patch(s.users.worker, { companyId: s.foreign });
      await ctx.db.insert("workerProfiles", {
        companyId: s.foreign,
        userId: s.users.worker,
        workerType: "contractor_1099",
        workerStatus: "active",
        primaryRole: "cleaner",
        eligibleRoles: ["cleaner"],
        onboardingStatus: "complete",
        jobEligibilityStatus: "eligible",
        fastModeEligible: true,
        createdAt: 1,
        updatedAt: 1,
      });
      await ctx.db.patch(shared.copiedJobId, {
        cleanerIds: [s.users.worker],
        status: "confirmed",
      });
    });
    await s.t.mutation(api.mutations.jobs.startJob, {
      ...s.auth("worker"),
      jobId: shared.copiedJobId,
    });
    const form = await s.materialize(shared.copiedJobId),
      items = await s.items(form),
      addon = items.at(-1)!;
    await s.t.mutation(api.mutations.forms.confirmSection, {
      ...s.auth("worker"),
      formId: form,
      section: addon.section,
      sectionKey: addon.sectionKey,
    });
    expect((await s.items(form)).at(-1)?.completed).toBe(true);
    expect((await s.items(form))[0].completed).toBe(false);
    for (const section of groupExecutionSections(items).slice(0, -1))
      await s.t.mutation(api.mutations.forms.confirmSection, {
        ...s.auth("worker"),
        formId: form,
        section: section.label,
        sectionKey: section.sectionKey,
      });
    await expect(
      s.t.mutation(api.mutations.forms.submit, {
        ...s.auth("worker"),
        formId: form,
        performedWorkerIds: [s.users.worker],
      }),
    ).rejects.toThrow(/photo/i);
  });
});

describe("add-on creation and reference boundaries", () => {
  it("captures accepted proposal operational lines through actual owner creation without name inference", async () => {
    const s = await setup(),
      oven = await configure(s),
      windows = await configure(s, "Windows", mini("Windows task"));
    const requestId = await s.t.run((ctx) =>
      ctx.db.insert("clientRequests", {
        companyId: s.company,
        propertyId: s.property,
        createdAt: 1,
        status: "accepted",
        requesterName: "Synthetic",
        requesterEmail: "synthetic@test.dev",
        propertySnapshot: {},
        source: "manual",
        requestedAddOnSnapshots: [
          {
            sourceCompanyAddOnId: windows.id,
            name: "Windows",
            pricingMethod: "per_unit",
            priceCents: 300,
            quantity: 10,
            unitLabel: "window",
          },
        ],
      }),
    );
    const proposalId = await s.t.run((ctx) =>
      ctx.db.insert("proposals", {
        companyId: s.company,
        clientRequestId: requestId,
        createdByUserId: s.users.owner,
        title: "Accepted",
        clientName: "Synthetic",
        status: "accepted",
        createdAt: 1,
        updatedAt: 1,
        addOnLineItems: [
          {
            lineItemId: "accepted-oven",
            sourceType: "catalog",
            sourceCompanyAddOnId: oven.id,
            name: "Accepted Oven",
            pricingMethod: "flat",
            unitPriceCents: 2500,
            billingCadence: "one_time",
          },
        ],
      }),
    );
    const jobId = await s.t.mutation(api.mutations.jobs.create, {
      ...s.auth(),
      companyId: s.company,
      propertyId: s.property,
      cleanerIds: [],
      type: "standard",
      scheduledDate: "2099-01-01",
      durationMinutes: 60,
      proposalId,
      clientRequestId: requestId,
    });
    const capture = await s.captured(jobId);
    expect(capture?.sections.at(-1)?.addOn?.name).toBe("Accepted Oven");
    expect(JSON.stringify(capture)).not.toContain("Windows task");
  });
  it("validates reference publication, revision-scoped configuration and recipient/onward alias reads", async () => {
    const s = await setup();
    const issued = await s.t.mutation(api.referencePhotos.begin, {
      ...s.auth(),
      mimeType: "image/png",
    });
    const storageId = await s.t.run(async (ctx) => {
      const id = await ctx.storage.store(
        new Blob([
          Uint8Array.from(
            Buffer.from(
              "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aRZkAAAAASUVORK5CYII=",
              "base64",
            ),
          ),
        ]),
      );
      await ctx.db.patch(id, { contentType: issued.contentType });
      return id;
    });
    await s.t.mutation(api.referencePhotos.finish, {
      ...s.auth(),
      assetId: issued.assetId,
      intentId: issued.intentId,
      storageId,
    });
    const value = mini();
    value.sections[0].tasks[0].referencePhotoIds = [issued.assetId];
    const first = await configure(s, "With photo", value);
    expect(
      (
        await s.t.query(api.referencePhotos.urls, {
          ...s.auth("manager"),
          context: { kind: "configuration", revisionId: first.revisionId },
          assetIds: [issued.assetId],
        })
      )[0].url,
    ).toBeTruthy();
    await expect(
      s.t.query(api.referencePhotos.urls, {
        ...s.auth("manager"),
        context: { kind: "configuration" },
        assetIds: [issued.assetId],
      }),
    ).rejects.toThrow("included");
    const job = await newJob(s, [selected(first.id)]);
    await s.t.run((ctx) =>
      ctx.db.insert("ownerConnections", {
        companyAId: s.company,
        companyBId: s.foreign,
        status: "active",
        createdAt: 1,
      }),
    );
    const shared = await s.t.mutation(api.mutations.partners.shareJob, {
      ...s.auth(),
      jobId: job,
      toCompanyId: s.foreign,
      sharePackage: false,
    });
    const alias = (await s.captured(shared.copiedJobId))!.sections.at(-1)!
      .tasks[0].referencePhotoIds![0];
    expect(alias).not.toBe(issued.assetId);
    await expect(
      s.t.query(api.referencePhotos.urls, {
        ...s.auth("foreign"),
        context: { kind: "job", jobId: shared.copiedJobId },
        assetIds: [alias],
      }),
    ).rejects.toThrow("accept");
    await s.t.mutation(api.mutations.partners.acceptSharedJob, {
      ...s.auth("foreign"),
      sharedJobId: shared.sharedJobId,
    });
    expect(
      (
        await s.t.query(api.referencePhotos.urls, {
          ...s.auth("foreign"),
          context: { kind: "job", jobId: shared.copiedJobId },
          assetIds: [alias],
        })
      )[0].url,
    ).toBeTruthy();
    const onward = await s.t.mutation(api.mutations.partners.shareJob, {
      ...s.auth("foreign"),
      jobId: shared.copiedJobId,
      toCompanyId: s.company,
      sharePackage: false,
    });
    await s.t.mutation(api.mutations.partners.acceptSharedJob, {
      ...s.auth(),
      sharedJobId: onward.sharedJobId,
    });
    const next = (await s.captured(onward.copiedJobId))!.sections.at(-1)!
      .tasks[0].referencePhotoIds![0];
    expect(next).not.toBe(alias);
    await s.t.mutation(api.mutations.checklistDefinitions.archive, {
      ...s.auth(),
      definitionId: first.definitionId,
    });
    expect(
      (
        await s.t.query(api.referencePhotos.urls, {
          ...s.auth(),
          context: { kind: "job", jobId: job },
          assetIds: [issued.assetId],
        })
      )[0].url,
    ).toBeTruthy();
  });
  it("rejects subscription restrictions, reference forgery and property-condition mini sections", async () => {
    const s = await setup(),
      id = await catalog(s),
      value = mini();
    value.sections[0].propertyConditionCheck = true;
    await expect(saveMini(s, id, value)).rejects.toThrow("property-condition");
    const missing = await s.t.run((ctx) =>
      ctx.db.insert("referencePhotoAssets", {
        companyId: s.foreign,
        createdByUserId: s.users.foreign,
        createdAt: 1,
        state: "pending",
      }),
    );
    value.sections[0].propertyConditionCheck = false;
    value.sections[0].tasks[0].referencePhotoIds = [missing];
    await expect(saveMini(s, id, value)).rejects.toThrow("Reference");
    vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "true");
    try {
      await s.t.run((ctx) =>
        ctx.db.patch(s.company, { subscriptionStatus: "expired" }),
      );
      await expect(saveMini(s, id)).rejects.toThrow();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("add-on review identity guard",()=>{
 it("rejects stale reviewed add-on revisions even when the task content is unchanged",async()=>{
  const s=await setup(),first=await configure(s),job=await newJob(s,[selected(first.id)]),before=await s.captured(job);
  const review=await s.t.query(api.jobRequirements.previewRefresh,{...s.auth(),jobId:job,refreshMinute:1});
  const current=(await s.t.query(api.addOnChecklists.get,getArgs(s,first.id))).revision!;
  await s.t.mutation(api.addOnChecklists.save,{...getArgs(s,first.id),expectedDefinitionId:first.definitionId,expectedRevisionId:current._id,content:{name:"Another published name",purpose:current.purpose,applicability:current.applicability,sections:current.sections}});
  await expect(s.t.mutation(api.jobRequirements.refresh,{...s.auth(),jobId:job,expectedSnapshotId:before!.snapshot._id,expectedApplicableVersion:review.applicable!.version,requestId:"stale-addon-review"})).rejects.toThrow("changed");
  expect(await s.captured(job)).toEqual(before);
  await s.t.run(ctx=>ctx.db.patch(job,{cleanerIds:[s.users.worker]}));
  const worker=await s.t.query(api.queries.jobs.get,{...s.auth("worker"),userId:s.users.worker,jobId:job});
  expect(JSON.stringify((worker as any)?.requiredAddOns)).not.toContain("sourceCompanyAddOnId");
 });
});
