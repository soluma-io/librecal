"use client";

import { Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { RowMenu } from "@/components/overflow-menu";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { isTimed, RECIPIENT_LABELS, TRIGGER_LABELS } from "../schemas";
import { type WorkflowItem, type WorkflowScope, workflowActions, WorkflowSheet } from "./workflow-sheet";

export type { WorkflowItem, WorkflowScope };

function describe(w: WorkflowItem): string {
  const when = isTimed(w.trigger)
    ? `${w.offsetMinutes >= 60 && w.offsetMinutes % 60 === 0 ? `${w.offsetMinutes / 60} h` : `${w.offsetMinutes} min`} ${w.trigger === "before_start" ? "before the start" : "after the end"}`
    : TRIGGER_LABELS[w.trigger].toLowerCase();
  return `Email ${RECIPIENT_LABELS[w.recipient].toLowerCase()} ${when}`;
}

/**
 * Email workflows of one event type (NTF-005/006) or of a team (NTF-007): a list whose rows open
 * the workflow's sheet (`?workflow=<id>`, `?workflow=new`). The on/off state is a switch at the row's end.
 */
export function WorkflowsPanel({ scope, workflows }: { scope: WorkflowScope; workflows: WorkflowItem[] }) {
  const [busy, startTransition] = useTransition();
  const pathname = usePathname();
  const search = useSearchParams();
  const actions = workflowActions(scope);
  const open = search.get("workflow");
  const closeParams = new URLSearchParams(search);
  closeParams.delete("workflow");
  const closeHref = closeParams.size ? `${pathname}?${closeParams}` : pathname;
  const hrefFor = (value: string) => {
    const params = new URLSearchParams(search);
    params.set("workflow", value);
    return `${pathname}?${params}`;
  };
  const current = open && open !== "new" ? (workflows.find((w) => w.id === open) ?? null) : null;

  return (
    <section aria-labelledby="workflows-title" className="flex flex-col gap-2">
      <h2 id="workflows-title" className="text-sm font-semibold">
        Workflows
      </h2>
      <p className="text-sm text-muted-foreground">
        Automatic emails for {scope.kind === "team" ? "every event type of this team" : "this event type"}, such as
        reminders. Times are shown in each recipient’s time zone.
      </p>
      {workflows.length > 0 && (
        <ul className="flex flex-col">
          {workflows.map((w) => (
            <li key={w.id} className="flex min-h-14 items-center gap-3 border-b border-border px-2">
              <Link href={hrefFor(w.id)} scroll={false} className="flex min-w-0 flex-1 flex-col py-2 hover:underline">
                <span className="truncate text-sm font-medium">{w.name}</span>
                <span className="truncate text-xs text-muted-foreground">{describe(w)}</span>
              </Link>
              <Switch
                checked={w.enabled}
                disabled={busy}
                aria-label={`${w.name} is on`}
                onCheckedChange={(on) => startTransition(() => actions.toggle(scope.id, w.id, on))}
              />
              <RowMenu label={w.name}>
                <DropdownMenuItem asChild>
                  <Link href={hrefFor(w.id)} scroll={false}>
                    <Pencil aria-hidden />
                    Edit
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem
                  variant="destructive"
                  disabled={busy}
                  onSelect={() => startTransition(() => actions.remove(scope.id, w.id))}
                >
                  <Trash2 aria-hidden />
                  Delete
                </DropdownMenuItem>
              </RowMenu>
            </li>
          ))}
        </ul>
      )}
      {/* Inside a form section: a link styled as a button, not a quick action of the main view. */}
      <Button asChild variant="outline" className="self-start">
        <Link href={hrefFor("new")} scroll={false}>
          <Plus aria-hidden />
          New workflow
        </Link>
      </Button>
      {(open === "new" || current) && <WorkflowSheet scope={scope} workflow={current} closeHref={closeHref} />}
    </section>
  );
}
