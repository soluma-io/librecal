import { getLocale } from "next-intl/server";
import { getDb } from "@/db/client";
import { impersonationStatus } from "@/lib/auth/impersonation-policy";
import { getSession } from "@/lib/auth/session";
import { requestTime } from "@/lib/clock";
import { formatTime } from "@/lib/format";
import { personName } from "../server/service";
import { ImpersonationBanner } from "./impersonation-banner";

/**
 * Server side of the banner (ADM-016): renders it only while the session is an admin's
 * impersonation. Drop it at the top of any signed-in shell.
 */
export async function ImpersonationBannerSlot() {
  const session = await getSession();
  if (!session) return null;
  const status = impersonationStatus(session, requestTime());
  if (status.kind !== "active") return null;
  const [adminName, locale] = await Promise.all([personName(getDb(), status.impersonatorId), getLocale()]);
  const endsAt = formatTime(status.endsAt.getTime(), { locale, timeZone: session.user.timeZone ?? "UTC", hour12: session.user.timeFormat === 12 });
  return <ImpersonationBanner memberName={session.user.name} adminName={adminName ?? ""} write={status.write} endsAt={endsAt} />;
}
