import { readFileSync } from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";
import { NAMESPACE_FILES, type Namespace } from "../../lib/i18n/config";
import { icuArguments } from "../../lib/i18n/icu";
import { execSql } from "./helpers";

type Tree = { [key: string]: Tree | string };

function load(locale: "en" | "de", namespace: Namespace): Tree {
  const file = path.join(process.cwd(), "messages", locale, `${NAMESPACE_FILES[namespace]}.json`);
  return JSON.parse(readFileSync(file, "utf8")) as Tree;
}

function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([key, value]) =>
    typeof value === "string" ? [[prefix + key, value] as [string, string]] : leaves(value, `${prefix}${key}.`),
  );
}

/** Switches a signed-up user's saved language to German. */
export async function makeGerman(email: string): Promise<void> {
  await execSql('update "user" set locale = $1 where email = $2', ["de", email]);
}

/** The German message at `key` (dotted) in `namespace`. */
export function de(namespace: Namespace, key: string): string {
  let node: Tree | string = load("de", namespace);
  for (const part of key.split(".")) {
    if (typeof node === "string" || !(part in node)) throw new Error(`No German message ${namespace}.${key}`);
    node = node[part];
  }
  if (typeof node !== "string") throw new Error(`${namespace}.${key} is not a message`);
  return node;
}

const STOP_WORDS = /\b(the|and|your|you|with|this|that|please|select|choose|from|for|of|to|is|are|no|not|has|have|will|can)\b/i;

/** Static fragments of an ICU message: arguments and tags stripped, split where they were. */
function fragments(message: string): string[] {
  const names = icuArguments(message);
  const pieces = names.length ? message.split(/\{[^{}]*\}|<\/?[A-Za-z][\w-]*>/) : [message];
  return pieces.map((p) => p.trim()).filter((p) => p.length >= 8 && p.split(/\s+/).length >= 2);
}

/**
 * Fails when visible text still carries English: either an English catalog message that differs from its
 * German one (catalog leak), or an English stop word left after removing `fixtures` (forgotten literal).
 */
export function expectNoEnglishText(text: string, namespaces: readonly Namespace[], fixtures: readonly string[] = []): void {
  const problems: string[] = [];
  for (const ns of namespaces) {
    const german = new Map(leaves(load("de", ns)));
    for (const [key, en] of leaves(load("en", ns))) {
      if (german.get(key) === en) continue;
      for (const fragment of fragments(en)) {
        if (text.includes(fragment)) problems.push(`catalog leak: ${ns}.${key}: "${fragment}"`);
      }
    }
  }
  let rest = text;
  for (const fixture of fixtures) rest = rest.split(fixture).join(" ");
  for (const line of rest.split("\n")) {
    if (STOP_WORDS.test(line)) problems.push(`English word: "${line.trim()}"`);
  }
  if (problems.length) throw new Error(`English text on a German page:\n${problems.join("\n")}`);
}

export async function expectNoEnglish(page: Page, namespaces: readonly Namespace[], fixtures: readonly string[] = []): Promise<void> {
  expectNoEnglishText(await page.locator("body").innerText(), namespaces, fixtures);
}
