import { getTranslations } from "next-intl/server";
import { getEnv } from "@/lib/env";
import type { WebhookSummary } from "../server/scoped";
import { WebhookSheetFrame } from "./webhook-controls";
import { scopeActions, scopeLabel, type WebhookScopeView } from "./webhook-scope";

/**
 * The webhook sheet (API-001): a hook's address, scope, triggers and signing secret, or a blank
 * one to make a new hook. "Save" is its footer action; Send test, Roll secret and Delete are in
 * the footer's ⋮. Its open state is in the URL, so the page decides when to render it.
 */
export async function WebhookSheet({ hook, scope, closeHref }: { hook: WebhookSummary | null; scope: WebhookScopeView; closeHref: string }) {
  const say = await getTranslations("automation.webhooks.text");
  const actions = scopeActions(scope);
  const allowPrivate = getEnv().WEBHOOK_ALLOW_PRIVATE;
  if (!hook) {
    return (
      <WebhookSheetFrame
        hook={null}
        eventTypes={scope.kind === "user" ? scope.eventTypes : undefined}
        allowPrivate={allowPrivate}
        closeHref={closeHref}
        save={actions.create}
      />
    );
  }
  return (
    <WebhookSheetFrame
      hook={{ id: hook.id, url: hook.url, triggers: hook.triggers, scope: scopeLabel(scope, hook, say) }}
      allowPrivate={allowPrivate}
      closeHref={closeHref}
      save={actions.updateTriggers(hook.id)}
      roll={actions.roll(hook.id)}
      ping={actions.ping(hook.id)}
      remove={actions.remove(hook.id)}
    />
  );
}
