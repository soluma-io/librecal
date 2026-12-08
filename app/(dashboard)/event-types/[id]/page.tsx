import { redirect } from "next/navigation";
import { legacySection } from "@/features/event-types/editor/sections";

/**
 * The editor's own address opens Basics. An older link's `?section=` opens the section that holds
 * those settings now; the rest of its query (an open sheet) is kept.
 */
export default async function EventTypeEditorIndex({ params, searchParams }: PageProps<"/event-types/[id]">) {
  const { id } = await params;
  const query = new URLSearchParams();
  let section: string | undefined;
  for (const [key, value] of Object.entries(await searchParams)) {
    for (const v of [value].flat()) {
      if (v === undefined) continue;
      if (key === "section") section ??= v;
      else query.append(key, v);
    }
  }
  const rest = query.size ? `?${query}` : "";
  redirect(`/event-types/${encodeURIComponent(id)}/${legacySection(section) ?? "basics"}${rest}`);
}
