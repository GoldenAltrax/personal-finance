/**
 * Every page and API route must check the session itself (the proxy is a second
 * layer, not the only one). Parses each file with the TypeScript compiler:
 * - page.tsx: the default export's first statement is `await requireSession()`
 * - route.ts: every exported HTTP handler starts by calling requireApiSession()
 *   and returns its 401 response.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const APP_DIR = path.dirname(fileURLToPath(import.meta.url));
// Reachable without a session on purpose.
const PUBLIC_PAGES = new Set(["login/page.tsx"]);
const HTTP_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);

function files(dir: string, name: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? files(full, name) : e.name === name ? [full] : [];
  });
}

const parse = (file: string) =>
  ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
const hasModifier = (node: ts.Node, kind: ts.SyntaxKind) =>
  ts.canHaveModifiers(node) && !!ts.getModifiers(node)?.some((m) => m.kind === kind);

/** First statement of the default-exported function, if there is one. */
function defaultExportFirstStatement(file: ts.SourceFile): string | null {
  for (const node of file.statements) {
    if (ts.isFunctionDeclaration(node) && hasModifier(node, ts.SyntaxKind.DefaultKeyword)) {
      return node.body?.statements[0]?.getText(file) ?? "";
    }
  }
  return null;
}

function handlers(file: ts.SourceFile) {
  return file.statements
    .filter(
      (n): n is ts.FunctionDeclaration =>
        ts.isFunctionDeclaration(n) && hasModifier(n, ts.SyntaxKind.ExportKeyword),
    )
    .filter((n) => HTTP_METHODS.has(n.name?.text ?? ""))
    .map((n) => ({ name: n.name!.text, statements: n.body?.statements.map((s) => s.getText(file)) ?? [] }));
}

const pages = files(APP_DIR, "page.tsx");
const routes = files(APP_DIR, "route.ts");

describe("route protection", () => {
  it("finds the pages and API routes", () => {
    expect(pages.length).toBeGreaterThanOrEqual(20);
    expect(routes.length).toBeGreaterThanOrEqual(2);
  });

  it.each(pages.map((f) => [path.relative(APP_DIR, f), f]))("%s checks the session first", (rel, file) => {
    if (PUBLIC_PAGES.has(rel)) return;
    expect(defaultExportFirstStatement(parse(file)), `${rel} must start with await requireSession()`).toMatch(
      /^(const \w+ = )?await requireSession\(\);$/,
    );
  });

  it.each(routes.map((f) => [path.relative(APP_DIR, f), f]))(
    "%s handlers check the session first",
    (rel, file) => {
      const found = handlers(parse(file));
      expect(found.length, `${rel} exports no HTTP handlers`).toBeGreaterThan(0);
      for (const h of found) {
        expect(h.statements[0], `${h.name} in ${rel}`).toBe("const session = await requireApiSession();");
        expect(h.statements[1], `${h.name} in ${rel}`).toBe(
          "if (session instanceof Response) return session;",
        );
      }
    },
  );
});
