import { describe, expect, it } from "vitest";
import {
  assertEstimateQuoteReady,
  previewEstimateQuote,
} from "../smartEstimatePricing";
import { planEstimateTransfer } from "../estimateProposalTransfer";
import type { EstimateSelection } from "../estimateAddOns";
const extra = (
  id: string,
  cents: number,
  basis: EstimateSelection["chargeBasis"] = "one_time",
  firstService = false,
): EstimateSelection => ({
  line: {
    lineItemId: id,
    sourceType: "custom",
    name: id,
    pricingMethod: "flat",
    unitPriceCents: cents,
    billingCadence: basis === "monthly" ? "monthly" : "one_time",
  },
  chargeBasis: basis,
  firstService,
});
const input = {
  strategy: "flat",
  cadence: "one_time",
  baseCents: 15000,
} as const;
describe("canonical period-separated estimate quote", () => {
  it("shows explicit first service, subsequent service and separately billed extras without frequency conversion", () => {
    const q = previewEstimateQuote(
      input,
      [
        extra("linen", 1500, "per_service"),
        extra("oven", 5000, "one_time", true),
        extra("keys", 1000),
        extra("storage", 2500, "monthly"),
      ],
      "per_service",
    );
    expect(q.firstService).toMatchObject({
      first: { knownCents: 21500 },
      subsequent: { knownCents: 16500 },
      separateOneTime: { knownCents: 1000 },
    });
    expect(q.totals.monthly.knownCents).toBe(2500);
    expect(q.totals.one_time.knownCents).toBe(6000);
    expect(
      previewEstimateQuote(input, [extra("oven", 5000)], "per_service")
        .firstService,
    ).toBeUndefined();
  });
  it("keeps unresolved minima visible, allows incomplete draft preview and denies final approval", () => {
    const pending = extra("deep", 5000);
    pending.line.pricingMethod = "starting_at";
    const q = previewEstimateQuote(input, [pending], "one_time");
    expect(q.totals.one_time).toEqual({
      knownCents: 15000,
      lowerBoundCents: 20000,
      pendingCount: 1,
    });
    expect(() =>
      assertEstimateQuoteReady(input, [pending], "one_time"),
    ).toThrow("Finalize");
    expect(
      previewEstimateQuote(
        { ...input, baseCents: undefined },
        [pending],
        "one_time",
      ).baseComplete,
    ).toBe(false);
    pending.line.finalizedPriceCents = 7000;
    expect(
      assertEstimateQuoteReady(input, [pending], "one_time").totals.one_time
        .knownCents,
    ).toBe(22000);
  });
  it("uses existing quantity arithmetic and rejects duplicate identities and incompatible basis", () => {
    const unit = extra("windows", 1500);
    Object.assign(unit.line, {
      pricingMethod: "per_unit",
      unitLabel: "window",
      quantity: 3,
    });
    expect(
      previewEstimateQuote(input, [unit], "one_time").totals.one_time
        .knownCents,
    ).toBe(19500);
    expect(() => previewEstimateQuote(input, [unit, unit], "one_time")).toThrow(
      "unique",
    );
    expect(() => previewEstimateQuote(input, [], "monthly")).toThrow("basis");
  });
});
const selected = extra("oven", 5000);
const manual = extra("manual", 1000).line;
const args = {
  estimateId: "estimate" as any,
  revisionId: "revision" as any,
  estimateRevision: 1,
  proposalRevision: 1,
  selections: [selected],
  lines: [manual],
  managed: [],
  beforeBase: { oneTimePriceCents: 10000 },
  afterBase: { oneTimePriceCents: 15000 },
};
describe("deterministic proposal reconciliation", () => {
  it("reuses stable managed identities, preserves manual lines and honors selection order", () => {
    const a = planEstimateTransfer(args);
    const b = planEstimateTransfer({
      ...args,
      lines: a.view.finalLines,
      managed: a.mappings,
    });
    expect(b.view.changes[0].action).toBe("unchanged");
    expect(b.view.finalLines).toEqual(a.view.finalLines);
    expect(b.view.finalLines[0]).toEqual(manual);
    const c = planEstimateTransfer({
      ...args,
      selections: [extra("second", 2000), selected],
      lines: a.view.finalLines,
      managed: a.mappings,
    });
    expect(c.view.finalLines.map((l) => l.name)).toEqual([
      "manual",
      "second",
      "oven",
    ]);
  });
  it("requires explicit edited/deleted reconciliation and permits adopted approved values", () => {
    const a = planEstimateTransfer(args),
      target = a.view.finalLines[1];
    const edited = { ...target, unitPriceCents: 6000 };
    const changed = { ...args, lines: [manual, edited], managed: a.mappings };
    expect(planEstimateTransfer(changed).view.conflicts).toBe(1);
    expect(
      planEstimateTransfer({
        ...changed,
        resolutions: [{ selectionId: "oven", action: "restore" }],
      }).view.finalLines[1],
    ).toEqual(target);
    expect(
      planEstimateTransfer({
        ...changed,
        resolutions: [{ selectionId: "oven", action: "adopt" }],
      }).view.conflicts,
    ).toBe(1);
    expect(
      planEstimateTransfer({
        ...changed,
        selections: [extra("oven", 6000)],
        resolutions: [{ selectionId: "oven", action: "adopt" }],
      }).view.conflicts,
    ).toBe(0);
    expect(
      planEstimateTransfer({ ...changed, lines: [manual] }).view.changes[0]
        .reason,
    ).toBe("deleted");
    expect(
      planEstimateTransfer({ ...changed, selections: [] }).view.conflicts,
    ).toBe(1);
    const keep = planEstimateTransfer({
      ...changed,
      selections: [],
      resolutions: [{ selectionId: "oven", action: "keep_manual" }],
    });
    expect(keep.mappings).toEqual([]);
    expect(keep.view.finalLines).toEqual([manual, edited]);
    expect(
      planEstimateTransfer({
        ...changed,
        selections: [],
        resolutions: [{ selectionId: "oven", action: "remove" }],
      }).view.finalLines,
    ).toEqual([manual]);
  });
  it("detects request-origin overlap by identity and requires explicit adoption, never a name match", () => {
    const s: EstimateSelection = {
      ...selected,
      line: {
        ...selected.line,
        sourceType: "request_snapshot",
        sourceCompanyAddOnId: "catalog" as any,
        sourceClientRequestId: "request" as any,
      },
    };
    const line = { ...s.line, lineItemId: "request_line" };
    const a = planEstimateTransfer({
      ...args,
      selections: [s],
      lines: [manual, line],
    });
    expect(a.view.changes[0].reason).toBe("request_match");
    const b = planEstimateTransfer({
      ...args,
      selections: [s],
      lines: [manual, line],
      resolutions: [
        {
          selectionId: "oven",
          action: "adopt",
          proposalLineId: "request_line",
        },
      ],
    });
    expect(b.view.finalLines).toEqual([manual, line]);
    expect(b.mappings[0].proposalLineId).toBe("request_line");
  });
});
