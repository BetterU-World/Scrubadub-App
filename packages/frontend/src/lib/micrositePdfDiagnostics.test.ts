import { describe, expect, it } from "vitest";
import { parsePdfWorkerResult, pdfOwnerReason, readPdfWorkerResult, PDF_REASONS, validPdfDiagnostics } from "./micrositePdfDiagnostics";
import { PDF_INSPECTOR, PDF_POLICY, PDF_POLICY_V2 } from "./micrositePdfContract";
const result = (extra = {}) => ({ policy: PDF_POLICY, inspector: PDF_INSPECTOR, status: "rejected", ...extra });

describe("bounded inspection diagnostics", () => {
  it("requires an exact supported identity and diagnostics for V2, without accepting V1 results as V2", () => {
    const v2 = result({ policy: PDF_POLICY_V2, status: "passed", diagnostics: { version: 1, stage: "features" } });
    expect(parsePdfWorkerResult(v2, PDF_POLICY_V2).status).toBe("passed");
    for (const bad of [result({ status: "passed" }), { ...v2, policy: "unknown" }, { ...v2, inspector: "unknown" }, { ...v2, diagnostics: undefined }, { ...v2, diagnostics: { version: 1, stage: "features", reason: "ACTIVE_CONTENT" } }]) {
      expect(parsePdfWorkerResult(bad, PDF_POLICY_V2).status).toBe("unavailable");
    }
    expect(parsePdfWorkerResult(v2).status).toBe("unavailable");
  });
  it("accepts old workers without inventing a persisted reason", () => {
    expect(parsePdfWorkerResult(result())).toEqual({ status: "rejected" });
    expect(pdfOwnerReason("rejected")).toBe("LEGACY_REJECTION");
    expect(pdfOwnerReason("passed")).toBeUndefined();
    expect(parsePdfWorkerResult(result({ status: "passed" }))).toEqual({ status: "passed" });
  });
  it.each(PDF_REASONS.slice(0, 8))("accepts safe document reason %s", reason => {
    expect(parsePdfWorkerResult(result({ diagnostics: { version: 1, stage: "features", reason } })).status).toBe("rejected");
  });
  it.each([
    { version: 2, stage: "features", reason: "ACTIVE_CONTENT" },
    { version: 1, stage: "features", reason: "SECRET_PARSER_MESSAGE" },
    { version: 1, stage: "features", reason: "LEGACY_REJECTION" },
    { version: 1, stage: "features", reason: "CHECK_TIMEOUT" },
    { version: 1, stage: "features", reason: "ACTIVE_CONTENT", raw: "private text" },
    { version: 1, stage: "features", reason: "ACTIVE_CONTENT", nodeCount: 120002 },
    { version: 1, stage: "features", reason: "ACTIVE_CONTENT", durationMs: -1 },
  ])("fails closed on invalid diagnostics %#", diagnostics => {
    expect(parsePdfWorkerResult(result({ diagnostics }))).toMatchObject({ status: "unavailable", diagnostics: { reason: "CHECK_UNAVAILABLE" } });
  });
  it("fails closed on unknown identities/statuses and leaked fields", () => {
    for (const bad of [null, [], result({ policy: "new-policy" }), result({ inspector: "unknown" }), result({ status: "safe" }), result({ stderr: "private" })]) {
      expect(parsePdfWorkerResult(bad).status).toBe("unavailable");
    }
    expect(validPdfDiagnostics("passed", { version: 1, stage: "features", reason: "ACTIVE_CONTENT" })).toBe(false);
  });
  it("bounds response bytes, JSON and transport failures", async () => {
    for (const response of [new Response("invalid"), new Response("x".repeat(4097)), new Response(null, { status: 503 })]) {
      expect((await readPdfWorkerResult(response)).status).toBe("unavailable");
    }
    expect(await readPdfWorkerResult(new Response(JSON.stringify(result())))).toEqual({ status: "rejected" });
  });
});
