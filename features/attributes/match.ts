import type { AttributeCondition, AttributeFilter } from "@/db/schema/attributes";
import type { RoutingAnswers } from "@/db/schema/routing";

/** Pure attribute matching (ADR-0015): does a member's attribute set satisfy a routing filter? */

export type AttributeType = "text" | "number" | "single_select" | "multi_select";
export type MemberAttributes = Map<string, { optionIds: string[]; value: string | null; weights: Map<string, number | null> }>;
export type AttributeCatalog = Map<string, { type: AttributeType; options: Map<string, string> }>;

const norm = (v: string): string => v.trim().toLowerCase();

function answerList(answer: RoutingAnswers[string] | undefined): string[] {
  if (answer === undefined) return [];
  return (Array.isArray(answer) ? answer : [answer]).map((v) => norm(String(v))).filter((v) => v !== "");
}

/** The option ids a condition names, or the options whose value equals a form answer. */
export function resolveOptions(condition: AttributeCondition, catalog: AttributeCatalog, answers: RoutingAnswers): Set<string> {
  const source = condition.value;
  if (source.kind === "options") return new Set(source.optionIds);
  if (source.kind === "text") return new Set();
  const wanted = new Set(answerList(answers[source.fieldKey]));
  const out = new Set<string>();
  for (const [id, value] of catalog.get(condition.attributeId)?.options ?? []) if (wanted.has(norm(value))) out.add(id);
  return out;
}

const sourceText = (condition: AttributeCondition, answers: RoutingAnswers): string[] => {
  const source = condition.value;
  if (source.kind === "text") return [norm(source.value)];
  if (source.kind === "field") return answerList(answers[source.fieldKey]);
  return [];
};

const toNumber = (v: string): number | null => {
  if (v.trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

export function conditionHolds(condition: AttributeCondition, member: MemberAttributes, catalog: AttributeCatalog, answers: RoutingAnswers): boolean {
  const type = catalog.get(condition.attributeId)?.type;
  const have = member.get(condition.attributeId);
  const negative = condition.operator === "not_in" || condition.operator === "not_equals";
  if (!type) return negative;

  if (type === "single_select" || type === "multi_select") {
    if (condition.operator !== "in" && condition.operator !== "not_in" && condition.operator !== "equals" && condition.operator !== "not_equals") return false;
    const wanted = resolveOptions(condition, catalog, answers);
    const any = (have?.optionIds ?? []).some((id) => wanted.has(id));
    return negative ? !any : any;
  }

  const value = have?.value ?? null;
  const targets = sourceText(condition, answers);
  if (type === "text") {
    const text = value === null ? null : norm(value);
    switch (condition.operator) {
      case "equals":
        return text !== null && targets.includes(text);
      case "not_equals":
        return text === null || !targets.includes(text);
      case "contains":
        return text !== null && targets.some((t) => t !== "" && text.includes(t));
      default:
        return false;
    }
  }
  // number
  if (value === null) return negative;
  const n = toNumber(value);
  if (n === null) return false;
  const nums = targets.map(toNumber).filter((t): t is number => t !== null);
  switch (condition.operator) {
    case "equals":
      return nums.includes(n);
    case "not_equals":
      return !nums.includes(n);
    case "gt":
      return nums.some((t) => n > t);
    case "lt":
      return nums.some((t) => n < t);
    default:
      return false;
  }
}

/** `all` or `any` over the conditions; an empty list never matches. */
export function filterMatches(filter: AttributeFilter, member: MemberAttributes, catalog: AttributeCatalog, answers: RoutingAnswers): boolean {
  if (filter.conditions.length === 0) return false;
  const test = (c: AttributeCondition) => conditionHolds(c, member, catalog, answers);
  return filter.match === "all" ? filter.conditions.every(test) : filter.conditions.some(test);
}

/** The highest weight among the member's values of the attribute whose option is in `optionIds`. */
export function weightFor(member: MemberAttributes, attributeId: string, optionIds: ReadonlySet<string>): number | null {
  const have = member.get(attributeId);
  if (!have) return null;
  let best: number | null = null;
  for (const id of have.optionIds) {
    const w = have.weights.get(id) ?? null;
    if (optionIds.has(id) && w !== null && (best === null || w > best)) best = w;
  }
  return best;
}
