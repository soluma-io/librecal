import { getTranslations } from "next-intl/server";
import { EditorNavSlot } from "@/features/event-types/editor/editor-nav-slot";
import { loadTeamEditor } from "@/features/event-types/editor/load";
import { editorBase } from "@/features/event-types/editor/sections";
import { teamTabHref } from "@/features/teams/components/team-tabs";

/** A team event type's editor takes the sidebar over: Back to the team, its sections, Help. */
export default async function TeamEditorNav({ params }: PageProps<"/teams/[id]/event-types/[eventTypeId]/[section]">) {
  const { id, eventTypeId } = await params;
  const editor = await loadTeamEditor(id, eventTypeId);
  if (!editor) return null;
  const t = await getTranslations("eventTypes.editorNav");
  return (
    <EditorNavSlot
      kind={{ kind: "team", managed: editor.managed }}
      base={editorBase({ kind: "team", teamId: id, id: eventTypeId })}
      back={{ href: teamTabHref(id, "event-types"), label: t("backTo", { name: editor.team.name }) }}
    />
  );
}
