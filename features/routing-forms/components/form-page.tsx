import { Inbox, type LucideIcon, Save, Share2, Split, TextCursorInput } from "lucide-react";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { BarLabel, PageHeader, PAGE_CLASS } from "@/components/page-header";
import { ShellView } from "@/components/shell/shell-view";
import { ViewRow, ViewTabs } from "@/components/shell/view-row";
import { Button } from "@/components/ui/button";
import type { DbOrTx } from "@/db/client";
import { CopyButton } from "@/features/dashboard/components/copy-button";
import type { NavIcon } from "@/features/dashboard/nav";
import { EmbedSheet } from "@/features/embed/components/embed-sheet";
import { formTarget } from "@/features/embed/targets";
import { teamCrumbs, teamTabHref } from "@/features/teams/components/team-tabs";
import { requestTime } from "@/lib/clock";
import { getEnv } from "@/lib/env";
import { formHref, type FormTab } from "../paths";
import { DEFAULT_ROUTING_FORM } from "../schemas";
import { createRoutingFormAction, saveRoutingFormAction } from "../server/actions";
import type { CsvResponse } from "../server/csv";
import type { ManagedTeam } from "../server/page";
import { listEventTypeOptions, type RoutingFormRow } from "../server/service";
import { FormActionsMenu } from "./delete-form-button";
import { ROUTING_FORM_ID, RoutingFormBuilder } from "./routing-form-builder";

/** The top bar's place: the panel item's icon and name, and the path before the form's own name. */
export type FormPlace = { icon: NavIcon; title: string; crumbs: { label: string; href?: string }[] };

/**
 * A team form's place, as for the team's event types: the panel stays on Teams, so the bar reads
 * Teams / <team> (an admin's Administration / Teams / <team>), the team linking to its Routing
 * forms tab.
 */
export async function teamFormPlace({ team, viewer }: ManagedTeam): Promise<FormPlace> {
  const t = await getTranslations("teams.page.crumbs");
  const [head, ...path] = teamCrumbs(viewer).map((c) => ({ label: t(c.key), href: c.href }));
  return {
    icon: "teams",
    title: head!.label,
    crumbs: [...path, { label: team.name, href: teamTabHref(team.id, "routing-forms") }],
  };
}

const TABS = ["questions", "rules", "responses", "share"] as const;
type Tab = (typeof TABS)[number];
/** One glyph per view, at 16 px beside its word. */
const TAB_ICONS: Record<Tab, LucideIcon> = { questions: TextCursorInput, rules: Split, responses: Inbox, share: Share2 };
const tabIcon = (tab: Tab) => {
  const Icon = TAB_ICONS[tab];
  return <Icon strokeWidth={1.75} />;
};
const DAY_MS = 86_400_000;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const answerText = (value: string | string[] | number | undefined): string =>
  Array.isArray(value) ? value.join(", ") : value === undefined ? "" : String(value);

/** A row of the Share tab: what it is, its value, the action. */
const SHARE_ROW = "grid items-center gap-x-3 gap-y-1 border-b border-border py-2 medium:grid-cols-[180px_minmax(0,1fr)_120px_28px]";
const RESPONSE_COLS = "medium:grid-cols-[140px_minmax(0,1fr)_160px_160px]";
const RESPONSE_ROW = `grid gap-x-3 gap-y-1 border-b border-border px-2 py-2 ${RESPONSE_COLS}`;

/**
 * A routing form's page, a person's own or a team's, for whoever may manage it: Questions, Rules,
 * Responses and Share, each its own `?tab=`. The caller has checked access and names the place;
 * the form's name ends the top bar's path.
 */
export async function RoutingFormView({
  db,
  form,
  rows,
  place,
  owner,
  query,
}: {
  db: DbOrTx;
  form: RoutingFormRow;
  rows: readonly CsvResponse[];
  place: FormPlace;
  /** Who owns the form, for the view row's end: "you" or the team's name. */
  owner: string;
  query: Readonly<Record<string, string | string[] | undefined>>;
}) {
  const [t, tr, tf] = await Promise.all([
    getTranslations("routingForms.form"),
    getTranslations("routingForms.responses"),
    getTranslations("routingForms.share"),
  ]);
  const tab: Tab = TABS.find((t) => t === first(query.tab)) ?? "questions";
  const eventTypes = await listEventTypeOptions(db, { userId: form.ownerUserId, teamId: form.teamId });
  const now = requestTime();
  const recent = rows.filter((r) => now - r.createdAt.getTime() < 30 * DAY_MS).length;
  const ownerKey = form.teamId ?? "personal";
  const appUrl = getEnv().APP_URL.replace(/\/$/, "");
  const publicUrl = `${appUrl}/forms/${form.id}`;
  const headlessUrl = `${publicUrl}/route?${form.fields[0]?.key ?? "field"}=value`;
  const href = (to?: FormTab) => formHref(form, to);
  const embed = formTarget({ id: form.id, name: form.name });
  const sheet = first(query.embed) === `form:${form.id}` && embed ? <EmbedSheet target={embed} closeHref={href("share")} /> : null;
  const ruleNumber = (ruleId: string) => form.rules.findIndex((r) => r.id === ruleId) + 1;
  const editing = tab === "questions" || tab === "rules";

  return (
    <ShellView sheet={sheet}>
      <PageHeader
        className="-mb-4"
        icon={place.icon}
        title={place.title}
        crumbs={[...place.crumbs, { label: form.name }]}
        status={form.disabled ? t("notAccepting") : t("accepting")}
        actions={
          <>
            {editing && (
              <Button type="submit" form={ROUTING_FORM_ID} size="bar">
                <Save aria-hidden />
                <BarLabel>{t("save")}</BarLabel>
              </Button>
            )}
            <FormActionsMenu formId={form.id} name={form.name} accepting={!form.disabled} />
          </>
        }
      />
      <ViewRow end={tab === "responses" ? t("endResponses", { recent, owner }) : t("end", { owner })}>
        <ViewTabs
          label={t("tabsLabel")}
          tabs={[
            { label: t("tabQuestions"), count: form.fields.length, href: href(), current: tab === "questions", icon: tabIcon("questions") },
            { label: t("tabRules"), count: form.rules.length, href: href("rules"), current: tab === "rules", icon: tabIcon("rules") },
            { label: t("tabResponses"), count: rows.length, href: href("responses"), current: tab === "responses", icon: tabIcon("responses") },
            { label: t("tabShare"), href: href("share"), current: tab === "share", icon: tabIcon("share") },
          ]}
        />
      </ViewRow>

      {editing && (
        <RoutingFormBuilder
          view={tab}
          initial={{
            name: form.name,
            description: form.description,
            fields: form.fields,
            rules: form.rules,
            fallback: form.fallback,
            disabled: form.disabled,
          }}
          ownerKey={ownerKey}
          eventTypesByOwner={{ [ownerKey]: eventTypes }}
          action={saveRoutingFormAction.bind(null, form.id)}
        />
      )}

      {tab === "responses" &&
        (rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">{tr("empty")}</p>
        ) : (
          <section aria-label={tr("label", { name: form.name })}>
            <div aria-hidden className={`hidden h-8 items-center gap-x-3 border-b border-border px-2 text-xs font-medium text-muted-foreground medium:grid ${RESPONSE_COLS}`}>
              <span>{tr("colTime")}</span>
              <span>{tr("colAnswers")}</span>
              <span>{tr("colMatched")}</span>
              <span>{tr("colRouted")}</span>
            </div>
            <ul>
              {rows.map((r) => {
                const n = r.matchedRuleId === null ? 0 : ruleNumber(r.matchedRuleId);
                return (
                  <li key={r.id} className={RESPONSE_ROW}>
                    <time dateTime={r.createdAt.toISOString()} className="text-xs text-muted-foreground tabular-nums">
                      {tr("utc", { when: r.createdAt.toISOString().replace("T", " ").slice(0, 16) })}
                    </time>
                    <span className="min-w-0 text-sm break-words">
                      {form.fields
                        .map((f) => [f.label || f.key, answerText(r.answers[f.key])] as const)
                        .filter(([, value]) => value !== "")
                        .map(([label, value]) => `${label}: ${value}`)
                        .join(" · ")}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {r.matchedRuleId === null ? tr("fallback") : n > 0 ? tr("rule", { n }) : tr("deletedRule")}
                    </span>
                    <span className="min-w-0 text-sm break-all">{r.action.kind === "event_type" ? tr("eventType", { id: r.action.eventTypeId }) : r.action.kind === "external_url" ? r.action.url : r.action.message}</span>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}

      {tab === "share" && (
        <section aria-label={tf("label")}>
          <div className={SHARE_ROW}>
            <span className="text-sm font-medium">{tf("publicLink")}</span>
            <a href={publicUrl} className="min-w-0 font-mono text-xs break-all underline-offset-4 hover:underline">
              {publicUrl}
            </a>
            <CopyButton value={publicUrl} variant="outline" size="bar" aria-label={tf("copyPublic")} className="justify-self-start" iconClassName="size-3.5">
              {tf("copy")}
            </CopyButton>
          </div>
          {embed && (
            <div className={SHARE_ROW}>
              <span className="text-sm font-medium">{tf("embed")}</span>
              <span className="text-xs text-muted-foreground">{tf("embedHint")}</span>
              <Button asChild variant="outline" size="bar" className="justify-self-start">
                <Link href={`${href("share")}&embed=form:${form.id}`} scroll={false}>
                  {tf("getCode")}
                </Link>
              </Button>
            </div>
          )}
          <div className={SHARE_ROW}>
            <span className="text-sm font-medium">{tf("headless")}</span>
            <code className="min-w-0 font-mono text-xs break-all">{headlessUrl}</code>
            <CopyButton value={headlessUrl} variant="outline" size="bar" aria-label={tf("copyHeadless")} className="justify-self-start" iconClassName="size-3.5">
              {tf("copy")}
            </CopyButton>
          </div>
          <p className="py-2 text-xs text-muted-foreground">{tf("headlessHint")}</p>
        </section>
      )}
    </ShellView>
  );
}

/**
 * A new routing form, owned by the person (`teamId` null) or by a team. The caller has checked
 * access and names the place; "New form" ends the top bar's path. The owner is bound here, so a
 * new form never changes hands on the way.
 */
export async function NewRoutingFormView({ db, userId, teamId, place }: { db: DbOrTx; userId: string; teamId: string | null; place: FormPlace }) {
  const t = await getTranslations("routingForms.newPage");
  const ownerKey = teamId ?? "personal";
  const eventTypes = await listEventTypeOptions(db, { userId, teamId });
  return (
    <div className={PAGE_CLASS}>
      <PageHeader
        icon={place.icon}
        title={place.title}
        crumbs={[...place.crumbs, { label: t("crumb") }]}
        actions={
          <Button type="submit" form={ROUTING_FORM_ID} size="bar">
            <BarLabel>{t("create")}</BarLabel>
          </Button>
        }
      />
      <RoutingFormBuilder
        view="all"
        initial={DEFAULT_ROUTING_FORM}
        ownerKey={ownerKey}
        eventTypesByOwner={{ [ownerKey]: eventTypes }}
        action={createRoutingFormAction.bind(null, teamId)}
      />
    </div>
  );
}
