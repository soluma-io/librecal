import { Save } from "lucide-react";
import type { Metadata } from "next";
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
import { describeAction } from "@/features/routing-forms/server/csv";
import { listEventTypeOptions, listManageableTeams, listResponses, RoutingError } from "@/features/routing-forms/server/service";
import { requireUser } from "@/lib/auth/session";
import { requestTime } from "@/lib/clock";
import { getEnv } from "@/lib/env";

export const metadata: Metadata = { title: "Routing form" };

const TABS = ["questions", "rules", "responses", "share"] as const;
type Tab = (typeof TABS)[number];
const DAY_MS = 86_400_000;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const answerText = (value: string | string[] | number | undefined): string =>
  Array.isArray(value) ? value.join(", ") : value === undefined ? "" : String(value);

/** A row of the Share tab: what it is, its value, the action. */
const SHARE_ROW = "grid items-center gap-x-3 gap-y-1 border-b border-border py-2 medium:grid-cols-[180px_minmax(0,1fr)_120px_28px]";
const RESPONSE_COLS = "medium:grid-cols-[140px_minmax(0,1fr)_160px_160px]";
const RESPONSE_ROW = `grid gap-x-3 gap-y-1 border-b border-border px-2 py-2 ${RESPONSE_COLS}`;

export default async function RoutingFormPage({ params, searchParams }: PageProps<"/routing-forms/[id]">) {
  const { id } = await params;
  const query = await searchParams;
  const user = await requireUser();
  const db = getDb();
  const found = await listResponses(db, user.id, id).catch((error: unknown) => {
    if (error instanceof RoutingError) return null;
    throw error;
  });
  if (!found) notFound();
  const { form, rows } = found;
  const tab: Tab = TABS.find((t) => t === first(query.tab)) ?? "questions";
  const [eventTypes, teams] = await Promise.all([
    listEventTypeOptions(db, { userId: form.ownerUserId, teamId: form.teamId }),
    form.teamId ? listManageableTeams(db, user.id) : Promise.resolve([]),
  ]);
  const owner = form.teamId ? (teams.find((t) => t.id === form.teamId)?.name ?? "a team") : "you";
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
        icon="routing-forms"
        title={form.name}
        status={form.disabled ? "Not accepting" : "Accepting responses"}
        actions={
          <>
            {editing && (
              <Button type="submit" form={ROUTING_FORM_ID} size="bar">
                <Save aria-hidden />
                <BarLabel>Save</BarLabel>
              </Button>
            )}
            <FormActionsMenu formId={form.id} name={form.name} accepting={!form.disabled} />
          </>
        }
      />
      <ViewRow end={tab === "responses" ? `Responses, 30 days: ${recent} · Owner: ${owner}` : `Owner: ${owner}`}>
        <ViewTabs
          label="Routing form"
          tabs={[
            { label: "Questions", count: form.fields.length, href: base, current: tab === "questions" },
            { label: "Rules", count: form.rules.length, href: `${base}?tab=rules`, current: tab === "rules" },
            { label: "Responses", count: rows.length, href: `${base}?tab=responses`, current: tab === "responses" },
            { label: "Share", href: `${base}?tab=share`, current: tab === "share" },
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
          <p className="text-sm text-muted-foreground">No responses yet.</p>
        ) : (
          <section aria-label={`Responses to ${form.name}`}>
            <div aria-hidden className={`hidden h-8 items-center gap-x-3 border-b border-border px-2 text-xs font-medium text-muted-foreground medium:grid ${RESPONSE_COLS}`}>
              <span>Time</span>
              <span>Answers</span>
              <span>Matched rule</span>
              <span>Routed to</span>
            </div>
            <ul>
              {rows.map((r) => {
                const n = r.matchedRuleId === null ? 0 : ruleNumber(r.matchedRuleId);
                return (
                  <li key={r.id} className={RESPONSE_ROW}>
                    <time dateTime={r.createdAt.toISOString()} className="text-xs text-muted-foreground tabular-nums">
                      {r.createdAt.toISOString().replace("T", " ").slice(0, 16)} UTC
                    </time>
                    <span className="min-w-0 text-sm break-words">
                      {form.fields
                        .map((f) => [f.label || f.key, answerText(r.answers[f.key])] as const)
                        .filter(([, value]) => value !== "")
                        .map(([label, value]) => `${label}: ${value}`)
                        .join(" · ")}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {r.matchedRuleId === null ? "Fallback" : n > 0 ? `Rule ${n}` : "Deleted rule"}
                    </span>
                    <span className="min-w-0 text-sm break-all">{describeAction(r.action)}</span>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}

      {tab === "share" && (
        <section aria-label="Share">
          <div className={SHARE_ROW}>
            <span className="text-sm font-medium">Public link</span>
            <a href={publicUrl} className="min-w-0 font-mono text-xs break-all underline-offset-4 hover:underline">
              {publicUrl}
            </a>
            <CopyButton value={publicUrl} variant="outline" size="bar" aria-label="Copy public link" className="justify-self-start" iconClassName="size-3.5">
              Copy
            </CopyButton>
          </div>
          {embed && (
            <div className={SHARE_ROW}>
              <span className="text-sm font-medium">Embed</span>
              <span className="text-xs text-muted-foreground">Show this form on your website inline, as a floating button or in a popup.</span>
              <Button asChild variant="outline" size="bar" className="justify-self-start">
                <Link href={`${base}?tab=share&embed=form:${form.id}`} scroll={false}>
                  Get code
                </Link>
              </Button>
            </div>
          )}
          <div className={SHARE_ROW}>
            <span className="text-sm font-medium">Headless routing URL</span>
            <code className="min-w-0 font-mono text-xs break-all">{headlessUrl}</code>
            <CopyButton value={headlessUrl} variant="outline" size="bar" aria-label="Copy headless routing URL" className="justify-self-start" iconClassName="size-3.5">
              Copy
            </CopyButton>
          </div>
          <p className="py-2 text-xs text-muted-foreground">Send answers as URL parameters and the visitor is redirected at once.</p>
        </section>
      )}
    </ShellView>
  );
}
