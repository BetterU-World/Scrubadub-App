import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { dirname, resolve, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import ts from "typescript";

const frontendRoot = resolve(process.cwd(), "packages/frontend");
const apiRoot = resolve(frontendRoot, "api");
// sitemap consumes the exact same pure route/registry data as public rendering.
const shared = ["publicPagePaths", "publicDiscoveryRoutes", "productRegistry"].map(name => resolve(frontendRoot, "src/marketing", name + ".ts"));
const external = new Set(["node:http", "node:fs/promises", "convex/browser", "convex/server"]);
function emit(sourcePath: string) {
  return ts.transpileModule(readFileSync(sourcePath, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
  }).outputText;
}
function emittedImports(sourcePath: string) {
  const parsed = ts.createSourceFile(sourcePath + ".js", emit(sourcePath), ts.ScriptTarget.ES2020, true);
  const specifiers: string[] = [];
  function visit(node: ts.Node) {
    let specifier: ts.Expression | undefined;
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) specifier = node.moduleSpecifier;
    if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || ts.isIdentifier(node.expression) && node.expression.text === "require")) specifier = node.arguments[0];
    if (specifier) {
      if (!ts.isStringLiteral(specifier)) throw new Error("Untraceable runtime import in " + sourcePath);
      specifiers.push(specifier.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(parsed);
  return specifiers;
}
function graph(entry: string) {
  const visited = new Set<string>();
  function inspect(sourcePath: string) {
    if (visited.has(sourcePath)) return;
    visited.add(sourcePath);
    for (const specifier of emittedImports(sourcePath)) {
      if (!specifier.startsWith(".")) { expect(external.has(specifier), specifier).toBe(true); continue; }
      expect(specifier).toMatch(/\.js$/);
      const target = resolve(dirname(sourcePath), specifier.replace(/\.js$/, ".ts"));
      expect(target.startsWith(frontendRoot + sep), target).toBe(true);
      expect(target.startsWith(apiRoot + sep) || entry === "sitemap" && shared.includes(target), target).toBe(true);
      expect(existsSync(target), target).toBe(true);
      inspect(target);
    }
  }
  inspect(resolve(apiRoot, entry + ".ts"));
  return visited;
}

describe("Vercel Node ESM function graph", () => {
  it.each(["mini-site", "sitemap"])("%s has traceable resolvable imports within its narrow runtime boundary", entry => {
    const visited = graph(entry);
    expect([...visited].filter(path => !path.startsWith(apiRoot + sep)).sort()).toEqual(entry === "sitemap" ? [...shared].sort() : []);
    expect([...visited].some(path => path.includes("_generated") || path.includes(`${sep}convex${sep}`))).toBe(false);
  });

  it("runs both functions from an isolated package containing only the traced emitted modules", () => {
    const scratch = mkdtempSync(resolve(frontendRoot, ".runtime-graph-"));
    try {
      writeFileSync(resolve(scratch, "package.json"), '{"type":"module"}');
      for (const file of new Set([...graph("mini-site"), ...graph("sitemap")])) {
        const output = resolve(scratch, relative(frontendRoot, file).replace(/\.ts$/, ".js"));
        mkdirSync(dirname(output), { recursive: true }); writeFileSync(output, emit(file));
      }
      mkdirSync(resolve(scratch, "dist"));
      writeFileSync(resolve(scratch, "dist/app-shell.html"), '<div id="root"></div><!-- generic app shell -->');
      const script = `
        const sitemap = await import(${JSON.stringify(pathToFileURL(resolve(scratch, "api/sitemap.js")).href)});
        const mini = await import(${JSON.stringify(pathToFileURL(resolve(scratch, "api/mini-site.js")).href)});
        const response = {setHeader(){}, end(body){this.body=body;}};
        await mini.default({url:"/?slug=login"}, response);
        console.log(JSON.stringify({xml:sitemap.renderSitemap(["fictional-tenant", "fictional-tenant"]), status:response.statusCode, shell:response.body}));
      `;
      const result = JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", script], { encoding: "utf8", timeout: 15000, env: { ...process.env, VITE_CONVEX_URL: "" } }));
      expect(result.status).toBe(200); expect(result.shell).toContain("generic app shell");
      expect(result.xml.match(/<loc>/g)).toHaveLength(25); // 24 public pages plus one deduplicated tenant.
      expect(result.xml).toContain("/marketing/platform</loc>");
      expect(result.xml).toContain("/fictional-tenant</loc>");
    } finally {
      // Only remove the explicitly verified temporary directory inside this frontend checkout.
      if (!scratch.startsWith(frontendRoot + sep + ".runtime-graph-")) throw new Error("Unsafe scratch path");
      rmSync(scratch, { recursive: true, force: true });
    }
  });
});
