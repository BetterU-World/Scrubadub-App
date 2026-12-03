import { describe, expect, it } from "vitest";
import { parsePdfWorkerResult, pdfOwnerReason, readPdfWorkerResult, PDF_REASONS, validPdfDiagnostics } from "./micrositePdfDiagnostics";
import { PDF_INSPECTOR, PDF_POLICY } from "./micrositePdfContract";
const result = (extra = {}) => ({ policy: PDF_POLICY, inspector: PDF_INSPECTOR, status: "rejected", ...extra });

describe("bounded inspection diagnostics", () => {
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
