import { eq, inArray } from "drizzle-orm";
import type { DbOrTx } from "@/db/client";
import { routingForm, user } from "@/db/schema";
import type { RoutingAction, RoutingTraceStep } from "@/db/schema/routing";
import { requireTeamRole } from "@/features/teams/server/access";
import { evaluateRouting } from "../evaluate";
import { loadRoutedHosts } from "../hosts";
import { answersSchema } from "../schemas";
import { RoutingError } from "./service";

export type RoutingPreview = {
  action: RoutingAction;
  matchedRuleId: string | null;
  trace: RoutingTraceStep[];
  hosts: { userId: string; name: string; weight: number | null }[] | null;
  usedHostFallback: boolean;
  queueKey: string | null;
};

/**
 * "Test Preview" (RTE-008): what a submission with these answers would do, for the form's owner or a
 * team admin. Stores nothing: no response, no webhook, no workflow. A member of the form's team gets
 * FORBIDDEN, anyone else NOT_FOUND (ADR-0004).
 */
export async function previewRouting(db: DbOrTx, actorId: string, formId: string, rawAnswers: unknown): Promise<RoutingPreview> {
  const [form] = await db.select().from(routingForm).where(eq(routingForm.id, formId));
  if (!form) throw new RoutingError("NOT_FOUND");
  if (form.teamId === null) {
    if (form.ownerUserId !== actorId) throw new RoutingError("NOT_FOUND");
  } else {
    await requireTeamRole(db, actorId, form.teamId, "admin");
  }

  const parsed = answersSchema(form.fields).safeParse(rawAnswers);
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const issue of parsed.error.issues) errors[issue.path.join(".")] ??= issue.message;
    throw new RoutingError("INVALID_ANSWERS", errors);
  }
  const answers = parsed.data;
  const outcome = evaluateRouting(form, answers);
  const matched = form.rules.find((r) => r.id === outcome.matchedRuleId);
  const routed = matched?.hostFilter != null ? await loadRoutedHosts(db, form, matched, answers) : null;
  const ids = routed?.hosts.map((h) => h.userId) ?? [];
  const names = new Map(ids.length === 0 ? [] : (await db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, ids))).map((u) => [u.id, u.name]));
  return {
    action: outcome.action,
    matchedRuleId: outcome.matchedRuleId,
    trace: outcome.trace,
    hosts: routed ? routed.hosts.map((h) => ({ userId: h.userId, name: names.get(h.userId) ?? h.userId, weight: h.weight })) : null,
    usedHostFallback: routed?.usedFallback ?? false,
    queueKey: routed?.queueKey ?? null,
  };
}
