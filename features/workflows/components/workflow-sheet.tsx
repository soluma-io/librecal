"use client";

import { Workflow as WorkflowIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useActionState, useState, useTransition } from "react";
import { FormField } from "@/components/form-field";
import { TopBarMenu } from "@/components/overflow-menu";
import { ShellSheet } from "@/components/shell/shell-sheet";
import { SheetAction } from "@/components/shell/sheet-shortcut";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  deleteWorkflowAction,
  saveWorkflowAction,
  toggleWorkflowAction,
} from "@/features/event-types/server/extras-actions";
import { type ActionState, idle } from "@/lib/actions";
import { submitWithoutReset } from "@/lib/submit-without-reset";
import {
  DEFAULT_REMINDER,
  isTimed,
  RECIPIENT_LABELS,
  TEMPLATE_VARIABLES,
  TRIGGER_LABELS,
  WORKFLOW_RECIPIENTS,
  WORKFLOW_TRIGGERS,
  type WorkflowFormInput,
} from "../schemas";
import { deleteTeamWorkflowAction, saveTeamWorkflowAction, toggleTeamWorkflowAction } from "../server/team-actions";

export type WorkflowItem = WorkflowFormInput & { id: string; isDefault: boolean };

/** Whose workflows: one event type's (NTF-005) or a whole team's (NTF-007). */
export type WorkflowScope = { kind: "event_type"; id: string } | { kind: "team"; id: string };

export const workflowActions = (scope: WorkflowScope) =>
  scope.kind === "team"
    ? { save: saveTeamWorkflowAction, toggle: toggleTeamWorkflowAction, remove: deleteTeamWorkflowAction }
    : { save: saveWorkflowAction, toggle: toggleWorkflowAction, remove: deleteWorkflowAction };

const FORM_ID = "workflow-form";

/** The workflow's fields, as a form whose Save lives in the sheet's footer. */
function WorkflowFields({ scope, initial, id, onDone }: {
  scope: WorkflowScope; initial: WorkflowFormInput; id: string | null; onDone: () => void;
}) {
  const [form, setForm] = useState(initial);
  const [state, action] = useActionState<ActionState, FormData>(async (prev, data) => {
    const result = await workflowActions(scope).save(scope.id, id, prev, data);
    if (result.status === "success") onDone();
    return result;
  }, idle);
  const set = (patch: Partial<WorkflowFormInput>) => setForm((f) => ({ ...f, ...patch }));
  const errors = state.fieldErrors ?? {};
  const prefix = id ?? "new";

  return (
    <form id={FORM_ID} action={action} onSubmit={submitWithoutReset(action)} className="flex flex-col gap-3">
      <input type="hidden" name="payload" value={JSON.stringify(form)} />
      <FormField label="Name" htmlFor={`wf-name-${prefix}`} error={errors.name}>
        <Input
          id={`wf-name-${prefix}`}
          value={form.name}
          maxLength={100}
          onChange={(e) => set({ name: e.target.value })}
        />
      </FormField>
      <FormField label="When" htmlFor={`wf-trigger-${prefix}`}>
        <Select value={form.trigger} onValueChange={(v) => set({ trigger: v as WorkflowFormInput["trigger"] })}>
          <SelectTrigger id={`wf-trigger-${prefix}`} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {WORKFLOW_TRIGGERS.map((t) => (
              <SelectItem key={t} value={t}>
                {TRIGGER_LABELS[t]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormField>
      {isTimed(form.trigger) && (
        <FormField
          label={form.trigger === "before_start" ? "Minutes before" : "Minutes after"}
          htmlFor={`wf-offset-${prefix}`}
          error={errors.offsetMinutes}
        >
          <Input
            id={`wf-offset-${prefix}`}
            type="number"
            min={1}
            max={43200}
            value={form.offsetMinutes}
            onChange={(e) => set({ offsetMinutes: Number(e.target.value) })}
          />
        </FormField>
      )}
      <FormField label="Send to" htmlFor={`wf-recipient-${prefix}`}>
        <Select value={form.recipient} onValueChange={(v) => set({ recipient: v as WorkflowFormInput["recipient"] })}>
          <SelectTrigger id={`wf-recipient-${prefix}`} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {WORKFLOW_RECIPIENTS.map((r) => (
              <SelectItem key={r} value={r}>
                {RECIPIENT_LABELS[r]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormField>
      {form.recipient === "address" && (
        <FormField label="Email address" htmlFor={`wf-address-${prefix}`} error={errors.address}>
          <Input
            id={`wf-address-${prefix}`}
            type="email"
            value={form.address ?? ""}
            onChange={(e) => set({ address: e.target.value || null })}
          />
        </FormField>
      )}
      <FormField label="Subject" htmlFor={`wf-subject-${prefix}`} error={errors.subject}>
        <Input
          id={`wf-subject-${prefix}`}
          value={form.subject}
          maxLength={200}
          onChange={(e) => set({ subject: e.target.value })}
        />
      </FormField>
      <FormField
        label="Message"
        htmlFor={`wf-body-${prefix}`}
        hint={`Variables: ${TEMPLATE_VARIABLES.join(" ")}`}
        error={errors.body}
      >
        <Textarea
          id={`wf-body-${prefix}`}
          className="min-h-32"
          maxLength={5000}
          value={form.body}
          onChange={(e) => set({ body: e.target.value })}
        />
      </FormField>
      {state.status === "error" && (
        <Alert variant="destructive">
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}
    </form>
  );
}

/**
 * A workflow in the sheet: its fields in the body, "Save workflow" in the footer, Delete in the ⋮.
 * `workflow` is null for a new one. Closing, saving and deleting all return to `closeHref`.
 */
export function WorkflowSheet({ scope, workflow, closeHref }: {
  scope: WorkflowScope; workflow: WorkflowItem | null; closeHref: string;
}) {
  const router = useRouter();
  const [deleting, startDelete] = useTransition();
  const close = () => router.replace(closeHref, { scroll: false });
  return (
    <ShellSheet
      icon={WorkflowIcon}
      title={workflow?.name ?? "New workflow"}
      closeHref={closeHref}
      footer={{
        menu: workflow && (
          <TopBarMenu label="More actions for this workflow">
            <DropdownMenuItem
              variant="destructive"
              disabled={deleting}
              onSelect={() =>
                startDelete(async () => {
                  await workflowActions(scope).remove(scope.id, workflow.id);
                  close();
                })
              }
            >
              Delete
            </DropdownMenuItem>
          </TopBarMenu>
        ),
        action: <SheetAction form={FORM_ID}>Save workflow</SheetAction>,
      }}
    >
      <WorkflowFields
        key={workflow?.id ?? "new"}
        scope={scope}
        id={workflow?.id ?? null}
        initial={workflow ?? { ...DEFAULT_REMINDER, name: "New workflow" }}
        onDone={close}
      />
    </ShellSheet>
  );
}
