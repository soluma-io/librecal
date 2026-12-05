import { readFileSync } from "node:fs";
import { expect } from "vitest";
import ts from "typescript";
import { NAMESPACE_FILES, type Namespace } from "./config";
import { icuArguments } from "./icu";
import { SOURCE } from "./messages";
import identicalOk from "./identical-ok.json";
import ignored from "./server-text-ignore.json";
import { hasServerText, type ServerTextTable } from "./server-text";

type Found = { text: string; line: number };

function sentenceLike(text: string): boolean {
  return /^[A-Z]/.test(text) && /[a-z]/.test(text) && (/\s/.test(text) || /[.?!]$/.test(text));
}

function isLogCall(node: ts.Node): boolean {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return false;
  const target = node.expression.expression;
  return ts.isIdentifier(target) && (target.text === "console" || target.text === "logger");
}

/** Every sentence-like string literal in a file (maps such as FAILURE_MESSAGES included). */
export function collectServerText(file: string): Found[] {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const skip = new Set((ignored as { file: string; text: string }[]).filter((e) => e.file === file).map((e) => e.text));
  const found: Found[] = [];
  const add = (node: ts.Node, text: string) => {
    if (!sentenceLike(text) || skip.has(text)) return;
    found.push({ text, line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1 });
  };
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || isLogCall(node)) return;
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      add(node, node.text);
    } else if (ts.isTemplateExpression(node)) {
      let text = node.head.text;
      node.templateSpans.forEach((span, i) => {
        text += `{${i}}${span.literal.text}`;
      });
      add(node, text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function serverTableOf(namespace: Namespace): ServerTextTable {
  const table: ServerTextTable = { exact: {}, patterns: [] };
  const walk = (value: unknown) => {
    if (typeof value === "string") {
      if (/\{[A-Za-z_]\w*\}/.test(value)) table.patterns.push({ source: value, target: value });
      else table.exact[value] = value;
    } else if (value && typeof value === "object") for (const v of Object.values(value)) walk(v);
  };
  walk((SOURCE.en[namespace] as { server?: unknown }).server);
  return table;
}

/** Fails, listing ready-to-paste lines, when a sentence in `files` is not in the namespace's `server` subtree. */
export function expectServerTextCataloged(files: readonly string[], namespace: Namespace): void {
  const table = serverTableOf(namespace);
  const missing: string[] = [];
  for (const file of files) {
    for (const { text, line } of collectServerText(file)) {
      if (!hasServerText(table, text)) missing.push(`${file}:${line}  ${JSON.stringify(text)}`);
    }
  }
  expect(missing, `Not in messages/en/${NAMESPACE_FILES[namespace]}.json "server":\n${missing.join("\n")}`).toEqual([]);
}

function leaves(value: unknown, path = ""): Map<string, unknown> {
  const out = new Map<string, unknown>();
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const [key, child] of Object.entries(value)) {
      for (const [p, v] of leaves(child, path ? `${path}.${key}` : key)) out.set(p, v);
    }
  } else {
    out.set(path, value);
  }
  return out;
}

function exempt(key: string, en: string): boolean {
  if (!/[A-Za-z]/.test(en)) return true;
  if (!/\s/.test(en.trim()) && en.length <= 12) return true;
  return (identicalOk as string[]).includes(key);
}

/** Parity between en and de for one namespace: rules (a) to (e) of the plan. Keys are named `namespace.dotted.key`. */
export function expectNamespaceComplete(namespace: Namespace, options: { allowEmpty?: boolean } = {}): void {
  const en = leaves(SOURCE.en[namespace]);
  const de = leaves(SOURCE.de[namespace]);
  if (en.size === 0 && !options.allowEmpty) throw new Error(`${namespace}: no keys`);
  const problems: string[] = [];
  for (const [key, value] of en) {
    const name = `${namespace}.${key}`;
    if (typeof value !== "string") problems.push(`${name}: not a string`);
    if (!de.has(key)) {
      problems.push(`${name}: missing in de`);
      continue;
    }
    const german = de.get(key);
    if (typeof german !== "string") {
      problems.push(`${name}: de is not a string`);
      continue;
    }
    if (typeof value !== "string") continue;
    if (icuArguments(value).join() !== icuArguments(german).join()) problems.push(`${name}: ICU arguments differ`);
    if (german === value && !exempt(name, value)) problems.push(`${name}: de equals en`);
  }
  for (const key of de.keys()) if (!en.has(key)) problems.push(`${namespace}.${key}: in de, not in en`);
  expect(problems, problems.join("\n")).toEqual([]);
}
