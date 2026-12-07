"use client";

import { ShieldCheck, ShieldOff, Tags, UserMinus, UserPlus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type FormEvent, type ReactNode, useActionState, useState, useTransition } from "react";
import { CONFIG_FIELD_CLASS, ConfigField, SwitchList } from "@/components/config-fields";
import { RowMenu } from "@/components/overflow-menu";
import { ShellSheet } from "@/components/shell/shell-sheet";
import { SheetAction } from "@/components/shell/sheet-shortcut";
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
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Checkbox } from "@/components/ui/checkbox";
import { Combobox } from "@/components/ui/combobox";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { type ActionState, idle } from "@/lib/actions";
import { useServerText } from "@/lib/i18n/server-text-client";
import { submitWithoutReset } from "@/lib/submit-without-reset";
import { type MemberView, MembersTable } from "./members-table";

type Action = (prev: ActionState, formData: FormData) => Promise<ActionState>;
type FutureBookings = "reassign" | "cancel";

/** Sends a payload-form action from a menu or a dialog. */
function sendPayload(action: Action, payload: unknown): Promise<ActionState> {
  const data = new FormData();
  data.set("payload", JSON.stringify(payload));
  return action(idle, data);
}

/**
 * The Members tab's column: the table and each row's ⋮. An admin's ⋮ has Make manager or Not a
 * manager, Set attributes (when the team has attributes) and Remove; a manager's has Set
 * attributes only. What an action says back shows above the table, where the person is looking.
 */
export function MembersPanel({
  teamName,
  members,
  selfId,
  attributesHref,
  actions,
}: {
  teamName: string;
  members: MemberView[];
  selfId: string;
  /** The address that opens a member's attributes sheet, the member's id following it; none when the team has no attributes. */
  attributesHref?: string;
  /** An admin's: who manages the team and who is in it. A manager gets none. */
  actions?: { setManager: Action; remove: Action };
}) {
  const t = useTranslations("teamMembers");
  const st = useServerText();
  const [state, setState] = useState<ActionState>(idle);
  const [busy, startTransition] = useTransition();
  const [removing, setRemoving] = useState<MemberView | null>(null);
  const [future, setFuture] = useState<FutureBookings>("reassign");

  /** `quiet`: a success needs no line of its own, the table already shows the change. */
  const run = (action: Action, payload: unknown, quiet = false) =>
    startTransition(async () => {
      const result = await sendPayload(action, payload);
      setState(quiet && result.status !== "error" ? idle : result);
    });

  const menu = (m: MemberView): ReactNode => {
    if (!actions && !attributesHref) return null;
    return (
      <RowMenu label={m.name}>
        {actions && (
          <DropdownMenuItem disabled={busy} onSelect={() => run(actions.setManager, { userId: m.userId, isManager: !m.isManager }, true)}>
            {m.isManager ? <ShieldOff aria-hidden /> : <ShieldCheck aria-hidden />}
            {m.isManager ? t("row.notManager") : t("row.makeManager")}
          </DropdownMenuItem>
        )}
        {attributesHref && (
          <DropdownMenuItem asChild>
            <Link href={`${attributesHref}${encodeURIComponent(m.userId)}`} scroll={false}>
              <Tags aria-hidden />
              {t("row.setAttributes")}
            </Link>
          </DropdownMenuItem>
        )}
        {actions && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              onSelect={() => {
                setFuture("reassign");
                setRemoving(m);
              }}
            >
              <UserMinus aria-hidden />
              {t("row.remove")}
            </DropdownMenuItem>
          </>
        )}
      </RowMenu>
    );
  };

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {state.message && (
        <p role={state.status === "error" ? "alert" : "status"} className={state.status === "error" ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>
          {st(state.message) ?? t("row.failed")}
        </p>
      )}
      <MembersTable members={members} selfId={selfId} showAttributes={Boolean(attributesHref)} menu={menu} />
      {actions && (
        <AlertDialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t("remove.title", { name: removing?.name ?? "", team: teamName })}</AlertDialogTitle>
              <AlertDialogDescription>{t("remove.body")}</AlertDialogDescription>
            </AlertDialogHeader>
            <RadioGroup value={future} onValueChange={(v) => setFuture(v as FutureBookings)} aria-label={t("remove.futureBookings")}>
              <div className="flex items-center gap-2">
                <RadioGroupItem id="remove-reassign" value="reassign" />
                <Label htmlFor="remove-reassign">{t("remove.reassign")}</Label>
              </div>
              <div className="flex items-center gap-2">
                <RadioGroupItem id="remove-cancel" value="cancel" />
                <Label htmlFor="remove-cancel">{t("remove.cancel")}</Label>
              </div>
            </RadioGroup>
            <AlertDialogFooter>
              <AlertDialogCancel>{t("remove.keep")}</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                disabled={busy}
                onClick={() => removing && run(actions.remove, { userId: removing.userId, futureBookings: future })}
              >
                {t("remove.confirm")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Add member

const ADD_FORM_ID = "add-member-form";

export type Candidate = { id: string; name: string; email: string };

/**
 * Add member (an admin's, rules 2 and 3): someone who already has an account joins the team at
 * once. Manager is off unless switched on. "Add member" in the footer (Mod+Enter); the sheet closes
 * when they are in.
 */
export function AddMemberSheet({ candidates, add, closeHref }: { candidates: Candidate[]; add: Action; closeHref: string }) {
  const t = useTranslations("teamMembers.add");
  const st = useServerText();
  const router = useRouter();
  const [values, setValues] = useState({ userId: "", isManager: false });
  const [state, action] = useActionState<ActionState, FormData>(async (prev, formData) => {
    const result = await add(prev, formData);
    if (result.status === "success") router.replace(closeHref, { scroll: false });
    return result;
  }, idle);
  const personError = state.fieldErrors?.userId;
  const empty = candidates.length === 0;
  return (
    <ShellSheet
      icon={UserPlus}
      title={t("title")}
      closeHref={closeHref}
      footer={empty ? undefined : { action: <SheetAction form={ADD_FORM_ID}>{t("submit")}</SheetAction> }}
    >
      {empty ? (
        <p className="text-sm text-muted-foreground">{t("noCandidates")}</p>
      ) : (
        <form id={ADD_FORM_ID} action={action} onSubmit={submitWithoutReset(action)} className="flex flex-col gap-4">
          <input type="hidden" name="payload" value={JSON.stringify(values)} />
          <p className="text-sm text-muted-foreground">{t("intro")}</p>
          <ConfigField name="add-member-person" label={t("person")} error={personError ? st(personError) : undefined}>
            <Combobox
              id="add-member-person"
              options={candidates.map((c) => ({ value: c.id, label: `${c.name} (${c.email})` }))}
              value={values.userId}
              onValueChange={(userId) => setValues((v) => ({ ...v, userId }))}
              placeholder={t("pick")}
              searchPlaceholder={t("search")}
              emptyText={t("noResults")}
              className={CONFIG_FIELD_CLASS}
              aria-invalid={personError ? true : undefined}
              aria-describedby={personError ? "add-member-person-error" : undefined}
            />
          </ConfigField>
          <SwitchList>
            <div className="flex min-h-14 items-center gap-3 px-3 py-2">
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <label htmlFor="add-member-manager" className="text-sm font-medium">
                  {t("manager")}
                </label>
                <span id="add-member-manager-hint" className="text-xs text-muted-foreground">
                  {t("managerDescription")}
                </span>
              </div>
              <Switch
                id="add-member-manager"
                checked={values.isManager}
                onCheckedChange={(isManager) => setValues((v) => ({ ...v, isManager }))}
                aria-describedby="add-member-manager-hint"
              />
            </div>
          </SwitchList>
          {state.status === "error" && state.message && !personError && (
            <Alert variant="destructive">
              <AlertDescription>{st(state.message)}</AlertDescription>
            </Alert>
          )}
        </form>
      )}
    </ShellSheet>
  );
}

// ------------------------------------------------------------------ a member's attribute values

const ATTRIBUTES_FORM_ID = "member-attributes-form";
const NONE = "__none";

export type AttributeField = {
  id: string;
  name: string;
  type: "text" | "number" | "single_select" | "multi_select";
  options: { id: string; value: string }[];
};
export type MemberValue = { attributeId: string; optionId: string | null; value: string | null; weight: number | null };

/** The form's state: a text per text or number attribute, the picked option ids per select. */
type Draft = Record<string, string | string[]>;

function draftOf(attributes: AttributeField[], values: MemberValue[]): Draft {
  const draft: Draft = {};
  for (const a of attributes) {
    const mine = values.filter((v) => v.attributeId === a.id);
    draft[a.id] = a.type === "text" || a.type === "number" ? (mine[0]?.value ?? "") : mine.flatMap((v) => (v.optionId ? [v.optionId] : []));
  }
  return draft;
}

/** Back to the stored shape; an option kept keeps its routing weight. */
function valuesOf(attributes: AttributeField[], draft: Draft, before: MemberValue[]): MemberValue[] {
  const weight = (attributeId: string, optionId: string) => before.find((v) => v.attributeId === attributeId && v.optionId === optionId)?.weight ?? null;
  return attributes.flatMap((a): MemberValue[] => {
    const value = draft[a.id];
    if (typeof value === "string") return value.trim() ? [{ attributeId: a.id, optionId: null, value: value.trim(), weight: null }] : [];
    return value.map((optionId) => ({ attributeId: a.id, optionId, value: null, weight: weight(a.id, optionId) }));
  });
}

/**
 * A member's attribute values (admins and the team's managers): one field per attribute, in the
 * team's order. "Save" in the footer (Mod+Enter); the sheet closes once saved.
 */
export function MemberAttributesSheet({
  name,
  attributes,
  values,
  save,
  closeHref,
}: {
  name: string;
  attributes: AttributeField[];
  values: MemberValue[];
  save: (payload: unknown) => Promise<ActionState>;
  closeHref: string;
}) {
  const t = useTranslations("teamMembers.attributes");
  const st = useServerText();
  const router = useRouter();
  const [draft, setDraft] = useState<Draft>(() => draftOf(attributes, values));
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const set = (id: string, value: string | string[]) => setDraft((d) => ({ ...d, [id]: value }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    startTransition(async () => {
      const result = await save(valuesOf(attributes, draft, values));
      if (result.status === "error") setError(st(result.message) ?? t("failed"));
      else router.replace(closeHref, { scroll: false });
    });
  };
  return (
    <ShellSheet
      icon={Tags}
      title={t("title", { name })}
      closeHref={closeHref}
      footer={{ action: <SheetAction form={ATTRIBUTES_FORM_ID}>{t("submit")}</SheetAction> }}
    >
      <form id={ATTRIBUTES_FORM_ID} onSubmit={submit} aria-busy={pending || undefined} className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">{t("intro")}</p>
        {attributes.map((a) => {
          const id = `attribute-${a.id}`;
          const value = draft[a.id];
          if (a.type === "text" || a.type === "number") {
            return (
              <ConfigField key={a.id} name={id} label={a.name}>
                <Input
                  id={id}
                  type={a.type === "number" ? "number" : "text"}
                  inputMode={a.type === "number" ? "decimal" : undefined}
                  maxLength={200}
                  value={typeof value === "string" ? value : ""}
                  onChange={(e) => set(a.id, e.target.value)}
                  className={CONFIG_FIELD_CLASS}
                />
              </ConfigField>
            );
          }
          const picked = Array.isArray(value) ? value : [];
          if (a.type === "single_select") {
            return (
              <ConfigField key={a.id} name={id} label={a.name}>
                <Select value={picked[0] ?? NONE} onValueChange={(v) => set(a.id, v === NONE ? [] : [v])}>
                  <SelectTrigger id={id} className={`${CONFIG_FIELD_CLASS} data-[size=default]:h-8 max-medium:data-[size=default]:h-10`}>
                    <SelectValue placeholder={t("pick")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>{t("none")}</SelectItem>
                    {a.options.map((o) => (
                      <SelectItem key={o.id} value={o.id}>
                        {o.value}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </ConfigField>
            );
          }
          return (
            <fieldset key={a.id} className="flex min-w-0 flex-col gap-1.5">
              <legend className="mb-1.5 text-xs text-muted-foreground">{a.name}</legend>
              {a.options.map((o) => {
                const optionId = `${id}-${o.id}`;
                return (
                  <div key={o.id} className="flex min-h-8 items-center gap-2">
                    <Checkbox
                      id={optionId}
                      checked={picked.includes(o.id)}
                      onCheckedChange={(checked) => set(a.id, checked ? [...picked, o.id] : picked.filter((p) => p !== o.id))}
                    />
                    <Label htmlFor={optionId} className="font-normal">
                      {o.value}
                    </Label>
                  </div>
                );
              })}
            </fieldset>
          );
        })}
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
      </form>
    </ShellSheet>
  );
}
