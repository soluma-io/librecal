"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import type { ActionState } from "@/lib/actions";
import { LOCKABLE_FIELDS, type LockableField } from "../schemas";
import { PayloadForm } from "./payload-form";

type Member = { userId: string; name: string };

const LOCK_ORDER = Object.keys(LOCKABLE_FIELDS) as LockableField[];

/** Managed event type (TEAM-008): who gets a copy, and which fields they can't change. */
export function ManagedPanel({
  members,
  assignees,
  lockedFields,
  action,
  inEditor,
}: {
  members: Member[];
  assignees: string[];
  lockedFields: LockableField[];
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  /** A section of the event type editor: its Save, at the foot, sends this too. */
  inEditor?: boolean;
}) {
  const t = useTranslations("teams");
  const [assigned, setAssigned] = useState(new Set(assignees));
  const [locked, setLocked] = useState(new Set(lockedFields));
  const flip = <T,>(set: Set<T>, value: T, on: boolean) => {
    const next = new Set(set);
    if (on) next.add(value);
    else next.delete(value);
    return next;
  };
  return (
    <section className="flex flex-col gap-3">
      {/* The heading and its intro as every editor section has them (Section in the editor's state). */}
      <div className="flex flex-col gap-1">
        <h2 className={inEditor ? "text-base font-semibold" : "font-medium"}>{t("managed.title")}</h2>
        <p className="text-sm text-muted-foreground">{t("managed.intro")}</p>
      </div>
      <PayloadForm
        action={action}
        payload={{ assignees: [...assigned], lockedFields: [...locked] }}
        submitLabel={t("managed.save")}
        editorExtra={inEditor}
      >
        {() => (
          <div className="grid gap-4 sm:grid-cols-2">
            <FieldSet data-pick-list className="gap-2">
              <FieldLegend variant="label">{t("managed.assigned")}</FieldLegend>
              {members.map((m) => (
                <Field key={m.userId} orientation="horizontal">
                  <Checkbox
                    id={`assign-${m.userId}`}
                    checked={assigned.has(m.userId)}
                    onCheckedChange={(v) => setAssigned((s) => flip(s, m.userId, v === true))}
                  />
                  <FieldLabel htmlFor={`assign-${m.userId}`} className="font-normal">
                    {m.name}
                  </FieldLabel>
                </Field>
              ))}
            </FieldSet>
            <FieldSet data-pick-list className="gap-2">
              <FieldLegend variant="label">{t("managed.locked")}</FieldLegend>
              {LOCK_ORDER.map((f) => (
                <Field key={f} orientation="horizontal">
                  <Checkbox
                    id={`lock-${f}`}
                    checked={locked.has(f)}
                    onCheckedChange={(v) => setLocked((s) => flip(s, f, v === true))}
                  />
                  <FieldLabel htmlFor={`lock-${f}`} className="font-normal">
                    {t(`lockable.${f}`)}
                  </FieldLabel>
                </Field>
              ))}
            </FieldSet>
          </div>
        )}
      </PayloadForm>
    </section>
  );
}
