import { getTranslations } from "next-intl/server";
import { EditorNavSlot } from "@/features/event-types/editor/editor-nav-slot";
import { loadPersonalEditor } from "@/features/event-types/editor/load";
import { editorBase } from "@/features/event-types/editor/sections";

/** A person's event type editor takes the sidebar over: Back to Event types, its sections, Help. */
export default async function PersonalEditorNav({ params }: PageProps<"/event-types/[id]/[section]">) {
  const { id } = await params;
  // The page itself answers a missing event type with the 404 page; the sidebar then keeps its own nav.
  if (!(await loadPersonalEditor(id))) return null;
  const t = await getTranslations("eventTypes.editorNav");
  return <EditorNavSlot kind={{ kind: "personal" }} base={editorBase({ kind: "personal", id })} back={{ href: "/event-types", label: t("back") }} />;
}
