import { Plus } from "lucide-react";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { ConfigCell, ConfigChips, ConfigSearch, ConfigTable, ConfigTableRow } from "@/components/config-list";
import { ConfigSection } from "@/components/config-page";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { type DeliveryFacts, timeAgo, webhookHealth } from "../overview";
import type { WebhookScopeChoices, WebhookSummary } from "../server/service";
import { ScopeFilter, type ScopeFilterOption } from "./scope-filter";
import {
  countByKind,
  filterText,
  matchesFilter,
  SCOPE_KINDS,
  scopeId,
  type ScopeT,
  scopeText,
  scopeToken,
  type WebhookFilter as Filter,
  webhooksHref,
  type WebhookScopeKind,
} from "./webhook-scope";

/** Endpoint, Scope, Status, Last delivery, the chevron; a phone keeps Endpoint, Scope and the chevron. */
const GRID =
  "grid-cols-[minmax(0,1fr)_minmax(0,1fr)_16px] medium:grid-cols-[minmax(0,1.6fr)_minmax(0,1.4fr)_72px_96px_16px]";
const WIDE = "max-medium:hidden";
export const NEW_WEBHOOK_HREF = "/settings/integrations/webhooks/new";
export const webhookHref = (id: string) => `/settings/integrations/webhooks/${id}`;

const shortUrl = (url: string) => url.replace(/^https?:\/\//, "");

/**
 * Administration > Integrations > Webhooks (rule 14's list): every webhook on the server with its
 * scope, a search and the scope filter (`?scope=`) with a count per scope, and "Create webhook"
 * at the column's foot. A row opens the webhook's page.
 */
export async function WebhooksTab({
  hooks,
  latest,
  filter,
  choices,
  query,
  now,
}: {
  hooks: readonly WebhookSummary[];
  latest: Readonly<Record<string, DeliveryFacts[]>>;
  filter: Filter | null;
  /** Names a filter's one target when no webhook has it. */
  choices?: WebhookScopeChoices;
  query?: string;
  now: number;
}) {
  const [t, say] = await Promise.all([
    getTranslations("integrations.webhooks"),
    getTranslations("automation.webhooks.text"),
  ]);
  const scopeT: ScopeT = (key, values) => t(`scope.${key}`, values);
  const kinds = Object.fromEntries(SCOPE_KINDS.map((k) => [k, t(`kinds.${k}`)])) as Record<WebhookScopeKind, string>;
  const counts = countByKind(hooks.map((h) => h.scope));
  const needle = query?.trim().toLowerCase();
  const shown = hooks.filter(
    (h) =>
      matchesFilter(h.scope, filter) &&
      (!needle || h.url.toLowerCase().includes(needle) || scopeText(h.scope, scopeT).toLowerCase().includes(needle)),
  );
  const withQuery = (f: Filter | null) => {
    const href = webhooksHref(f);
    return needle ? `${href}${href.includes("?") ? "&" : "?"}q=${encodeURIComponent(query!.trim())}` : href;
  };

  const targetsOf = (kind: Exclude<WebhookScopeKind, "organization">): ScopeFilterOption[] => {
    const seen = new Map<string, string>();
    for (const h of hooks) {
      const id = scopeId(h.scope);
      if (h.scope.kind === kind && id && !seen.has(id)) seen.set(id, scopeText(h.scope, scopeT));
    }
    return [...seen]
      .map(([id, label]) => ({ value: scopeToken({ kind, id }), label }))
      .sort((a, b) => a.label.localeCompare(b.label));
  };

  const chips = [
    { label: t("all"), count: hooks.length, href: withQuery(null), current: !filter },
    ...SCOPE_KINDS.filter((k) => counts[k] > 0 || filter?.kind === k).map((k) => ({
      label: kinds[k],
      count: counts[k],
      href: withQuery({ kind: k }),
      current: filter?.kind === k && !filter.id,
    })),
    ...(filter?.id
      ? [
          {
            label: filterText(
              filter,
              hooks.map((h) => h.scope),
              scopeT,
              kinds,
              choices,
            ),
            count: shown.length,
            href: withQuery(filter),
            current: true,
          },
        ]
      : []),
  ];

  return (
    <ConfigSection id="webhooks-heading" title={t("title")} description={t("description")}>
      <ConfigSearch
        label={t("searchLabel")}
        placeholder={t("searchPlaceholder")}
        defaultValue={query}
        hidden={{ scope: filter ? scopeToken(filter) : undefined }}
      >
        <ScopeFilter
          value={filter ? scopeToken(filter) : ""}
          kinds={SCOPE_KINDS.map((k) => ({ value: scopeToken({ kind: k }), label: kinds[k] }))}
          targets={[
            { heading: kinds.team, options: targetsOf("team") },
            { heading: kinds.person, options: targetsOf("person") },
            { heading: kinds.eventType, options: targetsOf("eventType") },
          ]}
        />
      </ConfigSearch>
      {hooks.length > 0 && <ConfigChips label={t("quickFilters")} chips={chips} />}
      <ConfigTable
        label={t("tableLabel")}
        grid={GRID}
        columns={[
          { label: t("columns.endpoint") },
          { label: t("columns.scope") },
          { label: t("columns.status"), className: WIDE },
          { label: t("columns.last"), className: WIDE },
          { label: "" },
        ]}
        empty={shown.length ? undefined : hooks.length ? t("emptyFiltered") : t("empty")}
      >
        {shown.map((hook) => {
          const deliveries = latest[hook.id] ?? [];
          const health = webhookHealth(hook.active, deliveries);
          const tried = deliveries.find((d) => d.status !== "pending" || d.attempts > 0);
          const scope = scopeText(hook.scope, scopeT);
          return (
            <ConfigTableRow
              key={hook.id}
              grid={GRID}
              href={webhookHref(hook.id)}
              label={t("open", { url: shortUrl(hook.url) })}
              data-testid={`webhook-row-${hook.id}`}
            >
              <ConfigCell title={hook.url}>{shortUrl(hook.url)}</ConfigCell>
              <ConfigCell title={scope} className="text-muted-foreground">
                {scope}
              </ConfigCell>
              <ConfigCell className={cn(WIDE, health === "failing" ? "text-attention" : "text-muted-foreground")}>
                {t(`status.${health}`)}
              </ConfigCell>
              <ConfigCell className={cn(WIDE, "tabular-nums text-muted-foreground")}>
                {tried ? timeAgo(tried.createdAt.getTime(), now, say) : t("never")}
              </ConfigCell>
            </ConfigTableRow>
          );
        })}
      </ConfigTable>
      <div className="flex justify-end">
        <Button asChild variant="outline" className="h-8 font-normal max-medium:h-10">
          <Link href={NEW_WEBHOOK_HREF}>
            <Plus aria-hidden />
            {t("create")}
          </Link>
        </Button>
      </div>
    </ConfigSection>
  );
}
