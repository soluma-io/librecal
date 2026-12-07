import { getTranslations } from "next-intl/server";
import type { FeedName } from "../components/display";

/** The feed name in this request's language, for `calendarName` and `accountDisplay` on server pages. */
export async function requestFeedName(): Promise<FeedName> {
  const t = await getTranslations("settings.accounts");
  return (host) => t("feedName", { host });
}
