import { Inbox, type LucideIcon, Save, Share2, Split, TextCursorInput } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BarLabel, PageHeader } from "@/components/page-header";
import { ShellView } from "@/components/shell/shell-view";
import { ViewRow, ViewTabs } from "@/components/shell/view-row";
import { Button } from "@/components/ui/button";
import { getDb } from "@/db/client";
import { CopyButton } from "@/features/dashboard/components/copy-button";
import { EmbedSheet } from "@/features/embed/components/embed-sheet";
import { formTarget } from "@/features/embed/targets";
import { FormActionsMenu } from "@/features/routing-forms/components/delete-form-button";
import { ROUTING_FORM_ID, RoutingFormBuilder } from "@/features/routing-forms/components/routing-form-builder";
import { saveRoutingFormAction } from "@/features/routing-forms/server/actions";
import { listEventTypeOptions, listManageableTeams, listResponses, RoutingError } from "@/features/routing-forms/server/service";
import { teamTabHref } from "@/features/teams/components/team-tabs";
import { requireUser } from "@/lib/auth/session";
import { requestTime } from "@/lib/clock";
import { getEnv } from "@/lib/env";
import { sessionActor } from "@/features/teams/server/actor";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("routingForms.form");
  return { title: t("metaTitle") };
}

const TABS = ["questions", "rules", "responses", "share"] as const;
type Tab = (typeof TABS)[number];
/** One glyph per view, at 16 px beside its word. */
const TAB_ICONS: Record<Tab, LucideIcon> = { questions: TextCursorInput, rules: Split, responses: Inbox, share: Share2 };
const DAY_MS = 86_400_000;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const answerText = (value: string | string[] | number | undefined): string =>
  Array.isArray(value) ? value.join(", ") : value === undefined ? "" : String(value);

/** A row of the Share tab: what it is, its value, the action. */
const SHARE_ROW = "grid items-center gap-x-3 gap-y-1 border-b border-border py-2 medium:grid-cols-[180px_minmax(0,1fr)_120px_28px]";
const RESPONSE_COLS = "medium:grid-cols-[140px_minmax(0,1fr)_160px_160px]";
const RESPONSE_ROW = `grid gap-x-3 gap-y-1 border-b border-border px-2 py-2 ${RESPONSE_COLS}`;

/**
 * A routing form, personal or a team's, for whoever may manage it: Questions, Rules, Responses and
 * Share. The top bar reads Routing forms / the form, with the team between for a team's form,
 * linking back to its team page's Routing forms tab.
 */
export default async function RoutingFormPage({ params, searchParams }: PageProps<"/routing-forms/[id]">) {
  const { id } = await params;
  const [index, t, tr, tf] = await Promise.all([
    getTranslations("routingForms.index"),
    getTranslations("routingForms.form"),
    getTranslations("routingForms.responses"),
    getTranslations("routingForms.share"),
  ]);
  const query = await searchParams;
  const user = await requireUser();
  const db = getDb();
  const found = await listResponses(db, sessionActor(user), id).catch((error: unknown) => {
    if (error instanceof RoutingError) return null;
    throw error;
  });
  if (!found) notFound();
  const { form, rows } = found;
  const tab: Tab = TABS.find((t) => t === first(query.tab)) ?? "questions";
  const [eventTypes, teams] = await Promise.all([
    listEventTypeOptions(db, { userId: form.ownerUserId, teamId: form.teamId }),
    form.teamId ? listManageableTeams(db, sessionActor(user)) : Promise.resolve([]),
  ]);
  const teamName = form.teamId ? (teams.find((team) => team.id === form.teamId)?.name ?? null) : null;
  const owner = form.teamId ? (teamName ?? t("ownerTeam")) : t("ownerYou");
  const now = requestTime();
  const recent = rows.filter((r) => now - r.createdAt.getTime() < 30 * DAY_MS).length;
  const ownerKey = form.teamId ?? "personal";
  const appUrl = getEnv().APP_URL.replace(/\/$/, "");
  const publicUrl = `${appUrl}/forms/${form.id}`;
  const headlessUrl = `${publicUrl}/route?${form.fields[0]?.key ?? "field"}=value`;
  const base = `/routing-forms/${form.id}`;
  const embed = formTarget({ id: form.id, name: form.name });
  const sheet = first(query.embed) === `form:${form.id}` && embed ? <EmbedSheet target={embed} closeHref={`${base}?tab=share`} /> : null;
  const ruleNumber = (ruleId: string) => form.rules.findIndex((r) => r.id === ruleId) + 1;
  const editing = tab === "questions" || tab === "rules";

  return (
    <ShellView sheet={sheet}>
      <PageHeader
        className="-mb-4"
        icon="event-types"
        title={index("title")}
        crumbs={[...(form.teamId ? [{ label: teamName ?? t("ownerTeam"), href: teamTabHref(form.teamId, "routing-forms") }] : []), { label: form.name }]}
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
          tabs={(
            [
              { id: "questions", label: t("tabQuestions"), count: form.fields.length, href: base },
              { id: "rules", label: t("tabRules"), count: form.rules.length, href: `${base}?tab=rules` },
              { id: "responses", label: t("tabResponses"), count: rows.length, href: `${base}?tab=responses` },
              { id: "share", label: t("tabShare"), href: `${base}?tab=share` },
            ] as const
          ).map(({ id, ...view }) => {
            const Icon = TAB_ICONS[id];
            return { ...view, current: tab === id, icon: <Icon strokeWidth={1.75} /> };
          })}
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
                <Link href={`${base}?tab=share&embed=form:${form.id}`} scroll={false}>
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
