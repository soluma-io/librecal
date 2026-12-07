"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { useActionState, useState, useTransition } from "react";
import { TopBarMenu } from "@/components/overflow-menu";
import type { Crumb } from "@/components/config-page";
import { BarLabel, PageHeader } from "@/components/page-header";
import { ViewRow } from "@/components/shell/view-row";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Combobox, timeZoneOptions } from "@/components/ui/combobox";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import type { NavIcon } from "@/features/dashboard/nav";
import { type ActionState, idle } from "@/lib/actions";
import { useServerText } from "@/lib/i18n/server-text-client";
import { submitWithoutReset } from "@/lib/submit-without-reset";
import { Plus } from "lucide-react";
import type { ScheduleForm } from "../schemas";
import type { Range } from "../week";
import { DateOverrides } from "./date-overrides";
import { WeekGlance } from "./week-glance";
import { WeeklyHours } from "./weekly-hours";

/**
 * One schedule's page body and its bars. The top bar holds Save, "+ New schedule" and a ⋮ (set as
 * default, delete, discard); the view row holds the name, the time zone and how many event types
 * use it. The weekly hours and the date overrides are on the left, the week at a glance beside them.
 * Everything is saved at once.
 *
 * A team's schedule uses the same editor in its team mode (`team`): the top bar names the team's
 * path with the schedule last, New schedule makes a team schedule, and there is no default to set.
 */
export function ScheduleEditor(props: {
  initial: ScheduleForm;
  isDefault: boolean;
  timeZones: string[];
  weekStart: number;
  /** Event types booking against this schedule. */
  eventTypeCount: number;
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  /** Absent for a team schedule: a team has no default schedule. */
  setDefault?: () => Promise<void>;
  remove: () => Promise<void>;
  /** A team's schedule: the top bar's place and path (the schedule's name follows it), New schedule's address, the delete confirmation's text. */
  team?: { icon: NavIcon; title: string; crumbs: Crumb[]; newHref: string; deleteBody: string };
}) {
  const t = useTranslations("availability.editor");
  const st = useServerText();
  const [form, setForm] = useState<ScheduleForm>(props.initial);
  const [saved, setSaved] = useState<ScheduleForm>(props.initial);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, startTransition] = useTransition();
  const [state, action, pending] = useActionState(async (prev: ActionState, formData: FormData) => {
    const result = await props.action(prev, formData);
    if (result.status === "success") setSaved(JSON.parse(String(formData.get("payload"))) as ScheduleForm);
    return result;
  }, idle);
  const errors = state.fieldErrors ?? {};
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);

  const setOverride = (date: string, ranges: Range[] | null) =>
    setForm((f) => ({
      ...f,
      overrides:
        ranges === null
          ? f.overrides.filter((o) => o.date !== date)
          : [...f.overrides.filter((o) => o.date !== date), { date, ranges }].toSorted((a, b) =>
              a.date.localeCompare(b.date),
            ),
    }));
  const usage = t("usedBy", { count: props.eventTypeCount });
  const { setDefault, team } = props;

  return (
    <>
      <PageHeader
        icon={team?.icon ?? "availability"}
        title={team ? team.title : saved.name}
        crumbs={team && [...team.crumbs, { label: saved.name }]}
        status={props.isDefault && <Badge variant="chip">{t("default")}</Badge>}
        actions={
          <>
            <Button size="bar" type="submit" form="schedule-form" disabled={pending}>
              {t("save")}
            </Button>
            <Button size="bar" variant="outline" asChild>
              <Link href={team?.newHref ?? "/availability?sheet=new"}>
                <Plus aria-hidden />
                <BarLabel>{t("newSchedule")}</BarLabel>
              </Link>
            </Button>
            <TopBarMenu>
              {setDefault && (
                <DropdownMenuItem disabled={props.isDefault || busy} onSelect={() => startTransition(() => setDefault())}>
                  {t("setDefault")}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem disabled={!dirty || pending} onSelect={() => setForm(saved)}>
                {t("discard")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" disabled={props.isDefault} onSelect={() => setConfirmDelete(true)}>
                {t("delete")}
              </DropdownMenuItem>
            </TopBarMenu>
          </>
        }
      />
      <ViewRow end={usage}>
        <div className="flex shrink-0 items-center gap-4 text-xs text-muted-foreground">
          <label htmlFor="name" className="flex items-center gap-1.5">
            {t("name")}
            <Input
              id="name"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              required
              form="schedule-form"
              maxLength={100}
              aria-invalid={errors.name ? true : undefined}
              className="h-7 w-44 bg-background px-2 text-foreground"
            />
          </label>
          <span className="flex items-center gap-1.5">
            <label htmlFor="timeZone">{t("timeZone")}</label>
            <Combobox
              id="timeZone"
              options={timeZoneOptions(props.timeZones, form.timeZone)}
              value={form.timeZone}
              onValueChange={(timeZone) => setForm({ ...form, timeZone })}
              searchPlaceholder={t("searchTimeZones")}
              aria-invalid={errors.timeZone ? true : undefined}
              className="h-7 w-56 bg-background text-foreground"
            />
          </span>
        </div>
      </ViewRow>

      <form
        id="schedule-form"
        action={action}
        onSubmit={submitWithoutReset(action)}
        className="grid items-start gap-6 wide:grid-cols-[minmax(0,1fr)_320px]"
      >
        <input type="hidden" name="payload" value={JSON.stringify(form)} />
        <div className="flex min-w-0 flex-col gap-4">
          {state.status === "success" && !dirty && (
            <p role="status" className="text-xs text-muted-foreground">
              {st(state.message)}
            </p>
          )}
          {state.status === "error" && state.message && (
            <Alert variant="destructive">
              <AlertDescription>
                {st(state.message)}
                {Object.keys(errors).length > 0 && (
                  <ul className="mt-1 list-disc pl-5">
                    {Object.entries(errors).map(([key, message]) => (
                      <li key={key}>{st(message)}</li>
                    ))}
                  </ul>
                )}
              </AlertDescription>
            </Alert>
          )}
          <section aria-labelledby="weekly-hours">
            <h2 id="weekly-hours" className="flex h-8 items-center text-xs font-medium text-muted-foreground">
              {t("weeklyHours")}
            </h2>
            <WeeklyHours
              rules={form.rules}
              weekStart={props.weekStart}
              onRulesChange={(update) => setForm((f) => ({ ...f, rules: update(f.rules) }))}
            />
          </section>
          <DateOverrides overrides={form.overrides} weekStart={props.weekStart} onOverrideChange={setOverride} />
          <p className="text-xs text-muted-foreground">{t("footnote")}</p>
        </div>
        <WeekGlance rules={form.rules} weekStart={props.weekStart} />
      </form>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteTitle", { name: saved.name })}</AlertDialogTitle>
            <AlertDialogDescription>{team?.deleteBody ?? t("deleteBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => startTransition(() => props.remove())}>
              {t("deleteConfirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
