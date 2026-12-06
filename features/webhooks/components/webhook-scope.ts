import type { Say } from "../overview";
import {
  createWebhookAction,
  deleteWebhookAction,
  pingWebhookAction,
  redeliverAction,
  rollSecretAction,
  setWebhookActiveAction,
  updateTriggersAction,
} from "../server/actions";
import {
  createTeamWebhookAction,
  deleteTeamWebhookAction,
  pingTeamWebhookAction,
  redeliverTeamAction,
  rollTeamSecretAction,
  setTeamWebhookActiveAction,
  updateTeamTriggersAction,
} from "../server/team-actions";

/** Whose webhooks a list and its sheet show: the signed-in user's own, or one team's. */
export type WebhookScopeView = { kind: "user"; eventTypes: readonly { id: string; title: string }[] } | { kind: "team"; teamId: string };

/** The scope's server actions; each is bound to its scope (and to one hook where it acts on one). */
export function scopeActions(scope: WebhookScopeView) {
  if (scope.kind === "team") {
    const { teamId } = scope;
    return {
      create: createTeamWebhookAction.bind(null, teamId),
      setActive: (id: string) => setTeamWebhookActiveAction.bind(null, teamId, id),
      updateTriggers: (id: string) => updateTeamTriggersAction.bind(null, teamId, id),
      roll: (id: string) => rollTeamSecretAction.bind(null, teamId, id),
      ping: (id: string) => pingTeamWebhookAction.bind(null, teamId, id),
      remove: (id: string) => deleteTeamWebhookAction.bind(null, teamId, id),
      redeliver: redeliverTeamAction.bind(null, teamId),
    };
  }
  return {
    create: createWebhookAction,
    setActive: (id: string) => setWebhookActiveAction.bind(null, id),
    updateTriggers: (id: string) => updateTriggersAction.bind(null, id),
    roll: (id: string) => rollSecretAction.bind(null, id),
    ping: (id: string) => pingWebhookAction.bind(null, id),
    remove: (id: string) => deleteWebhookAction.bind(null, id),
    redeliver: redeliverAction,
  };
}

/** What a hook covers, as the list and the sheet word it. */
export function scopeLabel(scope: WebhookScopeView, hook: { eventTypeTitle: string | null }, say: Say): string {
  if (scope.kind === "team") return say("scopeTeam");
  return hook.eventTypeTitle ?? say("scopeMine");
}
