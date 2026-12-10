import type { EmbedTarget } from "../target";
import { EmbedSheetView } from "./embed-sheet-view";
import { organizationAppUrl } from "@/lib/tenant/origin";

/**
 * The Embed sheet: tabs Inline, Floating button, Popup (and Email for one bookable event type)
 * in its view row, the settings, a live preview and the code, with "Copy code" in its footer.
 * Opened by `?embed=<target>` on the current page; `closeHref` is that page without it.
 */
export async function EmbedSheet({ target, closeHref }: { target: EmbedTarget; closeHref: string }) {
  return <EmbedSheetView target={target} closeHref={closeHref} appUrl={await organizationAppUrl()} />;
}
