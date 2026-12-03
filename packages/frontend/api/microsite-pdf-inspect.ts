import type { IncomingMessage, ServerResponse } from "node:http";
import { timingSafeEqual } from "node:crypto";
import type { Sandbox } from "@vercel/sandbox";
import { pdfPublicationPolicy } from "./_pdfPublicationPolicy.js";
import { pdfPublicationPolicyV3 } from "./_pdfPublicationPolicyV3.js";
import { pdfPublicationPolicyV2 } from "./_pdfPublicationPolicyV2.js";
import { PDF_LIMITS, PDF_POLICY, PDF_POLICY_V2, PDF_POLICY_V3, pdfInspector, supportedPdfIdentity, type PdfPolicy } from "../src/lib/micrositePdfContract.js";
import { parsePdfWorkerResult, pdfUnavailable, type PdfStage } from "../src/lib/micrositePdfDiagnostics.js";

const requestId = /^[a-z0-9]{20,64}$/;
const nonceId = /^[0-9a-f-]{36}$/;

function hasWorkerKey(value: string | undefined, key: string) {
  const actual = Buffer.from(value ?? "");
  const expected = Buffer.from(`Bearer ${key}`);
  return key.length >= 32 && actual.length === expected.length && timingSafeEqual(actual, expected);
}

async function boundedBytes(response: Response) {
  const length = Number(response.headers.get("Content-Length"));
  if (!response.ok || response.headers.get("Content-Type") !== "application/pdf" ||
    !Number.isSafeInteger(length) || length < 1 || length > PDF_LIMITS.bytes || !response.body) throw new Error("File unavailable");
  const output = Buffer.alloc(length);
  const reader = response.body.getReader();
  let offset = 0;
  let finished = false;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) { finished = true; break; }
      if (offset + value.length > length) throw new Error("File length changed");
      output.set(value, offset);
      offset += value.length;
    }
  } finally {
    if (!finished) await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  if (offset !== length) throw new Error("File length changed");
  return output;
}

export default async function handler(req: IncomingMessage & { body?: unknown }, res: ServerResponse) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex");
  const key = process.env.MICROSITE_PDF_WORKER_KEY ?? "";
  if (req.method !== "POST" || !hasWorkerKey(req.headers.authorization, key)) {
    res.statusCode = 404;
    res.end();
    return;
  }
  let sandbox: Awaited<ReturnType<typeof Sandbox.create>> | undefined;
  let result: ReturnType<typeof parsePdfWorkerResult> = pdfUnavailable();
  let stage: PdfStage = "worker";
  let policy: PdfPolicy = PDF_POLICY;
  try {
    if (Number(req.headers["content-length"]) > 1024) throw new Error("Invalid job");
    const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
    if (!body || typeof body !== "object" || !("jobId" in body) || typeof body.jobId !== "string" || !requestId.test(body.jobId) ||
      !("nonce" in body) || typeof body.nonce !== "string" || !nonceId.test(body.nonce)) throw new Error("Invalid job");
    if ("policy" in body || "inspector" in body) {
      if (!supportedPdfIdentity(body.policy, body.inspector)) throw new Error("Unsupported inspection identity");
      policy = body.policy;
    }
    const snapshotId = (policy === PDF_POLICY_V3 ? process.env.MICROSITE_PDF_V3_SNAPSHOT_ID : process.env.MICROSITE_PDF_SNAPSHOT_ID) ?? "";
    const site = new URL(process.env.MICROSITE_PDF_CONVEX_ORIGIN ?? "");
    if (!/^snap_[A-Za-z0-9]+$/.test(snapshotId) || site.protocol !== "https:" || site.pathname !== "/" ||
      site.username || site.password || site.search || site.hash) throw new Error("Worker unavailable");
    // Load the SDK only for a validated worker request. Previews can reject requests without its Node runtime flag.
    const { Sandbox } = await import("@vercel/sandbox");
    // Claim the authorized generation before launching any metered sandbox.
    stage = "transfer";
    const file = await fetch(new URL("/internal/microsite-pdf", site), {
      headers: { Authorization: `Bearer ${key}`, "X-Inspection-Job": body.jobId, "X-Inspection-Nonce": body.nonce,
        ...(policy !== PDF_POLICY ? { "X-Inspection-Policy": policy, "X-Inspection-Inspector": pdfInspector(policy) } : {}) },
      redirect: "error", signal: AbortSignal.timeout(8_000),
    });
    if (policy !== PDF_POLICY && (file.headers.get("X-Inspection-Policy") !== policy || file.headers.get("X-Inspection-Inspector") !== pdfInspector(policy))) throw new Error("Inspection identity mismatch");
    const input = await boundedBytes(file);
    stage = "worker";
    sandbox = await Sandbox.create({
      source: { type: "snapshot", snapshotId }, resources: { vcpus: 1 }, timeout: 35_000,
      networkPolicy: "deny-all", persistent: false, ports: [], mounts: {}, env: {},
    });
    if (sandbox.networkPolicy !== "deny-all" || sandbox.persistent) throw new Error("Sandbox configuration changed");
    const version = await sandbox.runCommand({ cmd: "/vercel/pdf-deps/bin/qpdf", args: ["--version"] });
    if (version.exitCode !== 0 || !(await version.stdout()).startsWith("qpdf version 12.4.2\n")) throw new Error("Inspector version unavailable");
    await sandbox.writeFiles([{ path: "/vercel/input.pdf", content: input }]);
    const command = await sandbox.runCommand({
      cmd: "timeout",
      args: ["--kill-after=1s", "12s", "prlimit", "--as=402653184", "--core=0", "--", "python3", "-c", policy === PDF_POLICY_V3 ? pdfPublicationPolicyV3 : policy === PDF_POLICY_V2 ? pdfPublicationPolicyV2 : pdfPublicationPolicy],
    });
    if (command.exitCode === 0) {
      const output = await command.stdout();
      if (Buffer.byteLength(output) <= 2048) {
        const guest = JSON.parse(output);
        if (guest && typeof guest === "object" && !Array.isArray(guest) && guest.diagnostics !== undefined &&
          Object.keys(guest).every(key => ["status", "diagnostics"].includes(key))) {
          result = parsePdfWorkerResult({ policy, inspector: pdfInspector(policy), ...guest }, policy);
        }
      }
    } else if (command.exitCode === 124) result = pdfUnavailable("worker", "CHECK_TIMEOUT");
  } catch (error) {
    result = pdfUnavailable(stage, error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name) ? "CHECK_TIMEOUT" : "CHECK_UNAVAILABLE");
  }
  finally {
    if (sandbox) await sandbox.stop().catch(() => {});
  }
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify({ policy, inspector: pdfInspector(policy), ...result }));
}
