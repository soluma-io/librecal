"use client";

import type { ReactNode } from "react";
import { ConfigForm } from "@/components/config-fields";
import { ConfigPage } from "@/components/config-page";
import { type ActionState, idle } from "@/lib/actions";
import { fromActionState, toFormData } from "@/lib/autosave";
import { type Autosave, useAutosave } from "@/lib/use-autosave";

type Action = (prev: ActionState, formData: FormData) => Promise<ActionState>;

/**
 * One admin settings page's values, saved on change (rule 13) through its section's action. The
 * action validates the whole section, so each save sends the saved values with the changed field
 * on top: a refused field keeps its value and error and holds back nothing else.
 */
export function useAdminSettings<V extends Record<string, string | boolean>>(saved: V, action: Action) {
  return useAutosave<V>(saved, async (values) => fromActionState(await action(idle, toFormData(values))));
}

/**
 * An Administration configuration page: Administration / <page> on the left of the top bar, the
 * title centred, one column. One tab only, so no tab row. `after` sits under the saved fields and
 * holds its own forms (image uploads).
 */
export function AdminConfigPage<V extends Record<string, unknown>>({ title, form, children, after }: {
  title: string; form: Autosave<V>; children: ReactNode; after?: ReactNode;
}) {
  return (
    <ConfigPage crumbs={[{ label: "Administration", href: "/admin" }, { label: title }]} title={title}>
      <ConfigForm form={form}>{children}</ConfigForm>
      {after}
    </ConfigPage>
  );
}
