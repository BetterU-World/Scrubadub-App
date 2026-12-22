// Convex 1.31 resolves external packages from this project's node_modules,
// even though Node/esbuild can fall back to a parent checkout's installation.
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (file) => JSON.parse(readFileSync(path.join(root, file), "utf8"));
const config = read("convex.json");
if (!config.node?.externalPackages?.includes("sharp")) {
  throw new Error("Sharp must remain external in convex.json for native image processing.");
}
const installed = path.join(root, "node_modules", "sharp", "package.json");
if (!existsSync(installed)) {
  throw new Error(
    "Install dependencies in this checkout with npm ci before running Convex. " +
    "A parent checkout's Sharp can load locally but will not be externalized by the pinned Convex CLI.",
  );
}
const version = JSON.parse(readFileSync(installed, "utf8")).version;
const locked = read("package-lock.json").packages["node_modules/sharp"]?.version;
if (version !== locked) {
  throw new Error(`Local Sharp ${version} does not match locked ${locked}; run npm ci in this checkout.`);
}
console.log(`Convex native dependency preflight: project-local sharp@${version}, configured external.`);
