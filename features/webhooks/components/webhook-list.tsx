import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { cn } from "@/lib/cn";
import { type DeliveryFacts, webhookHealth } from "../overview";
import type { WebhookSummary } from "../server/scoped";
import { lastText, triggerList } from "./list-text";
import { triggerNames } from "./trigger-text";
import { ActiveSwitch } from "./webhook-controls";
import { scopeActions, scopeLabel, type WebhookScopeView } from "./webhook-scope";

/** The hook and what it covers, its triggers, its last delivery, the Active switch. */
const GRID = "grid grid-cols-[minmax(0,1fr)_40px] items-center gap-x-3 px-2 medium:grid-cols-[minmax(0,1fr)_260px_160px_60px]";

/**
 * A scope's webhooks as bare rows (API-001): the address over what it covers, its triggers, its last
 * delivery and the Active switch. A row opens the hook's sheet by its link; the switch is the only
 * control on it.
 */
export async function WebhookList({
  hooks,
  latestByWebhook,
  now,
  scope,
  hrefFor,
  currentId,
  emptyText,
}: {
  hooks: readonly WebhookSummary[];
  latestByWebhook: Record<string, DeliveryFacts[]>;
  now: number;
  scope: WebhookScopeView;
  hrefFor: (hookId: string) => string;
  currentId?: string;
  emptyText: string;
}) {
  if (hooks.length === 0) return <p className="text-sm text-muted-foreground">{emptyText}</p>;
  const t = await getTranslations("automation.webhooks");
  const say = await getTranslations("automation.webhooks.text");
  const short = triggerNames(t, "triggerShort");
  const actions = scopeActions(scope);
  return (
    <ul aria-label={t("list.label")} className="flex flex-col">
      {hooks.map((hook) => {
        const latest = latestByWebhook[hook.id] ?? [];
        const failing = webhookHealth(hook.active, latest) === "failing";
        return (
          <li key={hook.id} className={cn("relative min-h-14 border-b border-border py-2 hover:bg-accent/40", GRID, hook.id === currentId && "bg-accent")}>
            <Link
              href={hrefFor(hook.id)}
              scroll={false}
              aria-current={hook.id === currentId ? "true" : undefined}
              className="flex min-w-0 flex-col after:absolute after:inset-0"
            >
              <span className="truncate font-medium">{hook.url.replace(/^https?:\/\//, "")}</span>
              <span className="truncate text-xs text-muted-foreground">{scopeLabel(scope, hook, say)}</span>
            </Link>
            <span className="truncate text-muted-foreground max-medium:hidden" title={triggerList(hook.triggers, short)}>
              {triggerList(hook.triggers, short)}
            </span>
            <span className={cn("truncate tabular-nums max-medium:hidden", failing ? "text-attention" : "text-muted-foreground")}>{lastText(latest, now, say)}</span>
            <span className="relative z-10 flex justify-end">
              <ActiveSwitch url={hook.url} active={hook.active} action={actions.setActive(hook.id)} />
            </span>
          </li>
        );
      })}
    </ul>
  );
}
