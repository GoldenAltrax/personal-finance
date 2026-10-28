/**
 * Server actions are public POST endpoints, so each one must check the session
 * itself. This parses every "use server" file under src/app with the TypeScript
 * compiler and fails if an exported action doesn't start with
 * `await requireSession()`, or if the file exports anything else.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const APP_DIR = path.dirname(fileURLToPath(import.meta.url));

// Reachable without a session on purpose.
const PUBLIC_ACTIONS = new Set(["loginAction", "logoutAction"]);

function serverActionFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return serverActionFiles(full);
    if (!/\.tsx?$/.test(entry.name) || entry.name.includes(".test.")) return [];
    return /^\s*["']use server["']/.test(fs.readFileSync(full, "utf8")) ? [full] : [];
  });
}

const isExported = (node: ts.Node) =>
  ts.canHaveModifiers(node) && !!ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);

/** Exported actions and their first statement; anything exported that isn't an async function or a type is a problem. */
export function inspect(source: string) {
  const file = ts.createSourceFile("actions.ts", source, ts.ScriptTarget.Latest, true);
  const actions: { name: string; async: boolean; firstStatement: string }[] = [];
  const problems: string[] = [];
  for (const node of file.statements) {
    if (ts.isFunctionDeclaration(node) && isExported(node)) {
      actions.push({
        name: node.name?.text ?? "(anonymous)",
        async: !!ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword),
        firstStatement: node.body?.statements[0]?.getText(file) ?? "",
      });
    } else if (ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node)) {
      // Types are erased; exporting them is fine.
    } else if (ts.isExportDeclaration(node)) {
      if (!node.isTypeOnly) problems.push(node.getText(file));
    } else if (isExported(node) || ts.isExportAssignment(node)) {
      problems.push(node.getText(file).split("\n")[0]);
    }
  }
  return { actions, problems };
}

const files = serverActionFiles(APP_DIR);

describe("server actions", () => {
  it("finds the action files", () => {
    expect(files.length).toBeGreaterThanOrEqual(5);
  });

  it.each(files.map((f) => [path.relative(APP_DIR, f), f]))(
    "%s: every action checks the session first",
    (_, file) => {
      const { actions, problems } = inspect(fs.readFileSync(file, "utf8"));
      // "use server" files may only export async functions (plus types); anything else would be a bug.
      expect(problems).toEqual([]);
      expect(actions.length).toBeGreaterThan(0);
      for (const { name, async, firstStatement } of actions) {
        expect(async, `${name} must be async`).toBe(true);
        if (PUBLIC_ACTIONS.has(name)) continue;
        expect(firstStatement, `${name} must start with await requireSession()`).toMatch(
          /^(const \w+ = )?await requireSession\(\);$/,
        );
      }
    },
  );

  it("catches actions that skip the check, however they're written", () => {
    const bad = inspect(`"use server";
      export async function a(x: { y: string }): Promise<{ ok: true }> { doThing(); await requireSession(); }
      export async function b() { await requireSession(); }
      export const c = async () => {};
      export function d() {}
      export { e };
      export type T = { z: number };
    `);
    expect(bad.actions.map((a) => [a.name, a.async, a.firstStatement])).toEqual([
      ["a", true, "doThing();"],
      ["b", true, "await requireSession();"],
      ["d", false, ""],
    ]);
    expect(bad.problems).toEqual(["export const c = async () => {};", "export { e };"]);
  });
});
