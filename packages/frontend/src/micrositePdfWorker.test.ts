import type { IncomingMessage, ServerResponse } from "node:http";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PDF_LIMITS, PDF_POLICY_V2, PDF_POLICY_V3, PDF_INSPECTOR, PDF_INSPECTOR_V3 } from "./lib/micrositePdfContract";

const sandbox = vi.hoisted(() => ({
  create: vi.fn(), stop: vi.fn(), runCommand: vi.fn(), writeFiles: vi.fn(),
}));
vi.mock("@vercel/sandbox", () => ({ Sandbox: { create: sandbox.create } }));
import handler from "../api/microsite-pdf-inspect";

const secret = "local-only-inspection-worker-key-123";
const jobId = "j".repeat(32);
const nonce = "e221713b-2ca6-441c-8b69-d35f66570c74";

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("MICROSITE_PDF_WORKER_KEY", secret);
  vi.stubEnv("MICROSITE_PDF_CONVEX_ORIGIN", "https://fixture.convex.site");
  vi.stubEnv("MICROSITE_PDF_SNAPSHOT_ID", "snap_fixture");
  sandbox.create.mockResolvedValue({ ...sandbox, networkPolicy: "deny-all", persistent: false });
  sandbox.stop.mockResolvedValue(undefined);
  sandbox.runCommand.mockResolvedValueOnce({ exitCode: 0, stdout: async () => "qpdf version 12.4.2\n" });
  sandbox.runCommand.mockResolvedValue({ exitCode: 0, stdout: async () => JSON.stringify({ status: "passed", diagnostics: { version: 1, stage: "features" } }) });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

async function call(authorization = `Bearer ${secret}`, extra = {}) {
  const request = { method: "POST", headers: { authorization, "content-length": "128" }, body: { jobId, nonce, ...extra } };
  const response = { statusCode: 200, value: "", setHeader: vi.fn(), end(value = "") { this.value = value; } };
  await handler(request as unknown as IncomingMessage, response as unknown as ServerResponse);
  return response;
}

it("requires a separate V3 dependency snapshot and binds the full parser identity",async()=>{
  const fetch=vi.fn(async()=>new Response('%PDF-1.4',{headers:{'Content-Type':'application/pdf','Content-Length':'8','X-Inspection-Policy':PDF_POLICY_V3,'X-Inspection-Inspector':PDF_INSPECTOR_V3}}));vi.stubGlobal('fetch',fetch);
  expect(JSON.parse((await call(undefined,{policy:PDF_POLICY_V3,inspector:PDF_INSPECTOR_V3})).value).status).toBe('unavailable');
  expect(fetch).not.toHaveBeenCalled();expect(sandbox.create).not.toHaveBeenCalled();
  vi.stubEnv('MICROSITE_PDF_V3_SNAPSHOT_ID','snap_v3');
  expect(JSON.parse((await call(undefined,{policy:PDF_POLICY_V3,inspector:PDF_INSPECTOR_V3})).value)).toMatchObject({policy:PDF_POLICY_V3,inspector:PDF_INSPECTOR_V3,status:'passed'});
  expect(sandbox.create.mock.calls[0][0].source.snapshotId).toBe('snap_v3');
  expect(sandbox.runCommand.mock.calls[1][0].args.at(-1)).toContain('def c2pa_manifest');
});

it("selects V2 only with an explicit identity and a matching authorized transfer", async () => {
  const fetch = vi.fn(async (_url: unknown, _options?: RequestInit) => new Response("%PDF-1.4", { headers: { "Content-Type": "application/pdf", "Content-Length": "8", "X-Inspection-Policy": PDF_POLICY_V2, "X-Inspection-Inspector": PDF_INSPECTOR } }));
  vi.stubGlobal("fetch", fetch);
  const result = JSON.parse((await call(undefined, { policy: PDF_POLICY_V2, inspector: PDF_INSPECTOR })).value);
  expect(result).toMatchObject({ policy: PDF_POLICY_V2, status: "passed" });
  expect(fetch.mock.calls[0][1]?.headers).toMatchObject({ "X-Inspection-Policy": PDF_POLICY_V2, "X-Inspection-Inspector": PDF_INSPECTOR });
  expect(sandbox.runCommand.mock.calls[1][0].args.at(-1)).toContain("validate_objects = validate_business_objects");
});

it.each<Record<string, string>>([{}, { "X-Inspection-Policy": "unknown", "X-Inspection-Inspector": PDF_INSPECTOR }])("rejects mismatched V2 transfer identities before paid execution %#", async headers => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("%PDF-1.4", { headers: { "Content-Type": "application/pdf", "Content-Length": "8", ...headers } })));
  expect(JSON.parse((await call(undefined, { policy: PDF_POLICY_V2, inspector: PDF_INSPECTOR })).value).status).toBe("unavailable");
  expect(sandbox.create).not.toHaveBeenCalled();
});

it("rejects unknown policy identities before transfer", async () => {
  const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
  expect(JSON.parse((await call(undefined, { policy: "unknown", inspector: PDF_INSPECTOR })).value).status).toBe("unavailable");
  expect(fetch).not.toHaveBeenCalled();
});

it("fails closed before paid execution when the worker credential or one-time claim is invalid", async () => {
  const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 404 }));
  vi.stubGlobal("fetch", fetch);
  expect((await call("Bearer wrong")).statusCode).toBe(404);
  expect(fetch).not.toHaveBeenCalled();
  expect(JSON.parse((await call()).value).status).toBe("unavailable");
  expect(sandbox.create).not.toHaveBeenCalled();
});

it("transfers one exact file only after the disposable deny-all sandbox is confirmed and stops on all outcomes", async () => {
  const data = Buffer.from("%PDF-1.4 synthetic fixture");
  vi.stubGlobal("fetch", vi.fn(async () => new Response(data, {
    headers: { "Content-Type": "application/pdf", "Content-Length": String(data.length) },
  })));
  const result = await call();
  expect(JSON.parse(result.value)).toMatchObject({ policy: "static-pdf-v1", inspector: "qpdf-12.4.2", status: "passed", diagnostics: { version: 1, stage: "features" } });
  expect(sandbox.create).toHaveBeenCalledWith({
    source: { type: "snapshot", snapshotId: "snap_fixture" }, resources: { vcpus: 1 },
    timeout: 35000, networkPolicy: "deny-all", persistent: false, ports: [], mounts: {}, env: {},
  });
  expect(sandbox.writeFiles).toHaveBeenCalledWith([{ path: "/vercel/input.pdf", content: data }]);
  expect(sandbox.stop).toHaveBeenCalledOnce();
  sandbox.create.mockResolvedValueOnce({ ...sandbox, networkPolicy: "allow-all", persistent: false });
  expect(JSON.parse((await call()).value).status).toBe("unavailable");
  expect(sandbox.writeFiles).toHaveBeenCalledOnce();
  expect(sandbox.stop).toHaveBeenCalledTimes(2);
});

it.each([
  [10 * 1024 * 1024, "passed"],
  [10 * 1024 * 1024 + 1, "passed"],
  [PDF_LIMITS.bytes - 1, "passed"],
  [PDF_LIMITS.bytes, "passed"],
  [PDF_LIMITS.bytes + 1, "unavailable"],
] as const)("enforces the bounded transfer for %i declared bytes", async (length, status) => {
  const data = Buffer.alloc(length, 0x42);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(data, {
    headers: { "Content-Type": "application/pdf", "Content-Length": String(length) },
  })));
  expect(JSON.parse((await call()).value).status).toBe(status);
  if (status === "passed") {
    const [files] = sandbox.writeFiles.mock.calls[0];
    expect(files[0].content.equals(data)).toBe(true);
    const [command] = sandbox.runCommand.mock.calls[1];
    expect(command.args.at(-1)).toContain(`INPUT.stat().st_size <= ${PDF_LIMITS.bytes}`);
    expect(sandbox.stop).toHaveBeenCalledOnce();
  } else expect(sandbox.create).not.toHaveBeenCalled();
});

it("cancels an overlong response even when its first chunk fills the declared length", async () => {
  const cancel = vi.fn();
  let byte = 0;
  const stream = new ReadableStream({
    pull(controller) { controller.enqueue(Uint8Array.of(++byte)); },
    cancel,
  });
  vi.stubGlobal("fetch", vi.fn(async () => new Response(stream, {
    headers: { "Content-Type": "application/pdf", "Content-Length": "1" },
  })));
  expect(JSON.parse((await call()).value).status).toBe("unavailable");
  expect(cancel).toHaveBeenCalledOnce();
  expect(sandbox.create).not.toHaveBeenCalled();
});

it.each([[124, "CHECK_TIMEOUT"], [137, "CHECK_UNAVAILABLE"]])("classifies outer process exit %i and stops the disposable sandbox", async (exitCode, reason) => {
  sandbox.runCommand.mockResolvedValue({ exitCode });
  vi.stubGlobal("fetch", vi.fn(async () => new Response("test", {
    headers: { "Content-Type": "application/pdf", "Content-Length": "4" },
  })));
  const result = JSON.parse((await call()).value);
  expect(result.status).toBe("unavailable");
  expect(result.diagnostics.reason).toBe(reason);
  expect(sandbox.stop).toHaveBeenCalledOnce();
});

it.each([
  "passed", "not-json", JSON.stringify({ status: "passed" }),
  JSON.stringify({ status: "passed", diagnostics: { version: 1, stage: "features", reason: "ACTIVE_CONTENT" } }),
  JSON.stringify({ status: "rejected", diagnostics: { version: 1, stage: "features", reason: "unknown" } }),
  JSON.stringify({ status: "passed", diagnostics: { version: 1, stage: "features" }, stderr: "private parser data" }),
  "x".repeat(2049),
])("fails closed and emits no raw guest output for malformed guest response %#", async output => {
  sandbox.runCommand.mockResolvedValue({ exitCode: 0, stdout: async () => output });
  vi.stubGlobal("fetch", vi.fn(async () => new Response("%PDF-1.4", { headers: { "Content-Type": "application/pdf", "Content-Length": "8" } })));
  const result = JSON.parse((await call()).value);
  expect(result).toMatchObject({ status: "unavailable", diagnostics: { reason: "CHECK_UNAVAILABLE" } });
  expect(JSON.stringify(result)).not.toContain("private parser data");
  expect(sandbox.stop).toHaveBeenCalledOnce();
});
