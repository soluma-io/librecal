import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { headers } from "next/headers";
import { forbidden, notFound } from "next/navigation";
import { UNAVAILABLE_HEADER } from "@/lib/tenant/mode";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("booking.unavailable");
  return { title: t("title"), robots: { index: false } };
}

/**
 * Shown in place of every page of an organization the platform suspended or cancelled (ADR-0023,
 * Stage 5): its booking pages, its sign-in and its dashboard alike. `proxy.ts` rewrites to it and
 * marks the request; reached any other way, the page does not exist.
 *
 * The notice (`forbidden.tsx`) answers 403, as the organization's API does: the platform refuses
 * the organization, the server itself is fine. 503 would tell monitors the server is down and
 * crawlers to come back, and a suspension has no time to give in Retry-After (a cancellation
 * never ends). A rewrite in the proxy cannot set the status, so the page throws `forbidden()`.
 */
export default async function OrganizationUnavailablePage(): Promise<never> {
  if ((await headers()).get(UNAVAILABLE_HEADER) !== "1") notFound();
  forbidden();
}
