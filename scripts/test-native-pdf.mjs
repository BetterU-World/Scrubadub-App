import { build } from "esbuild";
import { mkdtemp, writeFile, copyFile, rm, mkdir } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { fixtures } from "./fixtures/pdf-inspection/fixtures.mjs";
import { fixturesV2 } from "./fixtures/pdf-inspection/fixtures-v2.mjs";
import { fixturesV3 } from "./fixtures/pdf-inspection/fixtures-v3.mjs";

const prepare = process.argv[2] === "--prepare";
if (!prepare && (process.platform !== "linux" || !process.env.SCRUB_TEST_QPDF || !process.env.SCRUB_TEST_PYTHON)) {
  throw new Error("Required native validation needs Linux, SCRUB_TEST_QPDF and SCRUB_TEST_PYTHON; skipping is forbidden");
}
const directory = prepare ? path.resolve(process.argv[3]) : await mkdtemp(path.join(os.tmpdir(), "scrub-native-pdf-"));
await mkdir(directory, { recursive: true });
try {
  const modulePath = path.join(directory, "policy.mjs");
  await build({ entryPoints: ["packages/frontend/api/_pdfPublicationPolicy.ts"], outfile: modulePath, bundle: true, platform: "node", format: "esm" });
  const { pdfPublicationPolicy } = await import(pathToFileURL(modulePath).href);
  await writeFile(path.join(directory, "policy.py"), pdfPublicationPolicy);
  await writeFile(path.join(directory, "cases.json"), JSON.stringify((await fixtures()).map(({ bytes, ...fixture }) => ({ ...fixture, data: bytes.toString("base64") }))));
  const v2ModulePath = path.join(directory, "policy-v2.mjs");
  await build({ entryPoints: ["packages/frontend/api/_pdfPublicationPolicyV2.ts"], outfile: v2ModulePath, bundle: true, platform: "node", format: "esm" });
  const { pdfPublicationPolicyV2 } = await import(pathToFileURL(v2ModulePath).href);
  await writeFile(path.join(directory, "policy-v2.py"), pdfPublicationPolicyV2);
  const v2Cases = await fixturesV2();
  await writeFile(path.join(directory, "cases-v2.json"), JSON.stringify(v2Cases.map(({ bytes, ...fixture }) => ({ ...fixture, data: bytes.toString("base64") }))));
  const v3ModulePath = path.join(directory, "policy-v3.mjs");
  await build({ entryPoints: ["packages/frontend/api/_pdfPublicationPolicyV3.ts"], outfile: v3ModulePath, bundle: true, platform: "node", format: "esm" });
  const { pdfPublicationPolicyV3 } = await import(pathToFileURL(v3ModulePath).href);
  await writeFile(path.join(directory, "policy-v3.py"), pdfPublicationPolicyV3);
  const v3Cases = await fixturesV3();
  await writeFile(path.join(directory, "cases-v3.json"), JSON.stringify(v3Cases.map(({ bytes, ...fixture }) => ({ ...fixture, data: bytes.toString("base64") }))));
  await copyFile("scripts/fixtures/pdf-inspection/native_runner.py", path.join(directory, "native_runner.py"));
  if (!prepare) {
    const result = spawnSync(process.env.SCRUB_TEST_PYTHON, [path.join(directory, "native_runner.py")], { env: process.env, encoding: "utf8", timeout: 90_000, maxBuffer: 64 * 1024 });
    if (result.status !== 0) throw new Error(result.stderr || "Native policy validation failed");
    const report = JSON.parse(result.stdout);
    if (!report.exactLinuxLimits || report.v1Passed !== 31 || report.v2Documents !== v2Cases.length || report.v2Graph !== 9 || report.v2Faults !== 5 || report.v3Documents !== v3Cases.length || report.results.length !== report.passed) throw new Error("Native validation did not execute every required case");
    console.log(JSON.stringify(report));
  } else console.log("Prepared fictional-only native validation bundle");
} finally {
  if (!prepare && directory.startsWith(path.resolve(os.tmpdir()) + path.sep)) await rm(directory, { recursive: true, force: true });
}
