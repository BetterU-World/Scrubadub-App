import { PDF_POLICY, supportedPdfIdentity, type PdfPolicy } from "./micrositePdfContract.js";

export const PDF_REASONS = [
  "PASSWORD_PROTECTED", "ACTIVE_CONTENT", "EMBEDDED_FILES", "UNSAFE_REFERENCE",
  "UNSUPPORTED_FORM", "UNSUPPORTED_FEATURE", "MALFORMED_PDF", "DOCUMENT_LIMIT",
  "CHECK_TIMEOUT", "CHECK_UNAVAILABLE", "VERSION_CHANGED", "LEGACY_REJECTION",
  "C2PA_UNSUPPORTED", "C2PA_MALFORMED",
] as const;
export type PdfReason = typeof PDF_REASONS[number];
export const PDF_STAGES = ["input", "structure", "objects", "features", "transfer", "worker", "version", "lease"] as const;
export type PdfStage = typeof PDF_STAGES[number];
export type PdfOutcome = "passed" | "rejected" | "unavailable";
// Diagnostics are a separate, additive protocol; neither publication identity changes.
export type PdfDiagnostics = {
  version: 1; stage: PdfStage; reason?: PdfReason;
  durationMs?: number; inputBytes?: number; outputBytes?: number; objectCount?: number; nodeCount?: number;
};
const numericLimits = { durationMs: 60_000, inputBytes: 15 * 1024 * 1024, outputBytes: 24 * 1024 * 1024,
  objectCount: 12_001, nodeCount: 120_001 } as const;
const documentReasons: readonly PdfReason[] = [...PDF_REASONS.slice(0, 8), "C2PA_UNSUPPORTED", "C2PA_MALFORMED"];
const unavailableReasons: readonly PdfReason[] = ["CHECK_TIMEOUT", "CHECK_UNAVAILABLE", "VERSION_CHANGED"];
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

export function validPdfDiagnostics(status: PdfOutcome, value: unknown): value is PdfDiagnostics {
  if (!record(value) || value.version !== 1 || !PDF_STAGES.includes(value.stage as PdfStage)) return false;
  if (Object.keys(value).some(key => !["version", "stage", "reason", ...Object.keys(numericLimits)].includes(key))) return false;
  if (status === "passed" ? value.reason !== undefined :
    !(status === "rejected" ? documentReasons : unavailableReasons).includes(value.reason as PdfReason)) return false;
  for (const [key, limit] of Object.entries(numericLimits)) {
    const number = value[key];
    if (number !== undefined && (typeof number !== "number" || !Number.isSafeInteger(number) || number < 0 || number > limit)) return false;
  }
  return true;
}

export function pdfUnavailable(stage: PdfStage = "worker", reason: "CHECK_TIMEOUT" | "CHECK_UNAVAILABLE" | "VERSION_CHANGED" = "CHECK_UNAVAILABLE") {
  return { status: "unavailable" as const, diagnostics: { version: 1 as const, stage, reason } };
}

export function parsePdfWorkerResult(value: unknown, expectedPolicy: PdfPolicy = PDF_POLICY): { status: PdfOutcome; diagnostics?: PdfDiagnostics } {
  if (!record(value) || !supportedPdfIdentity(value.policy, value.inspector) || value.policy !== expectedPolicy ||
    !["passed", "rejected", "unavailable"].includes(value.status as string) ||
    Object.keys(value).some(key => !["policy", "inspector", "status", "diagnostics"].includes(key))) return pdfUnavailable();
  const status = value.status as PdfOutcome;
  // Old workers have no diagnostics. Do not fabricate a historical document reason.
  if (value.diagnostics === undefined) return expectedPolicy === PDF_POLICY ? { status } : pdfUnavailable();
  return validPdfDiagnostics(status, value.diagnostics) ? { status, diagnostics: value.diagnostics } : pdfUnavailable();
}

export function pdfOwnerReason(status: string, diagnostics?: PdfDiagnostics): PdfReason | undefined {
  if (status !== "rejected" && status !== "unavailable") return undefined;
  return diagnostics?.reason ?? (status === "rejected" ? "LEGACY_REJECTION" : "CHECK_UNAVAILABLE");
}

export async function readPdfWorkerResult(response: Response, expectedPolicy: PdfPolicy = PDF_POLICY) {
  if (!response.ok || !response.body) return pdfUnavailable();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > 4096) { await reader.cancel(); return pdfUnavailable(); }
      chunks.push(value);
    }
    const body = new Uint8Array(bytes);
    let offset = 0;
    for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.length; }
    return parsePdfWorkerResult(JSON.parse(new TextDecoder().decode(body)), expectedPolicy);
  } catch { return pdfUnavailable(); }
  finally { reader.releaseLock(); }
}
