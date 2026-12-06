import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { SchedulePage } from "../schedule-page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("availability.page");
  return { title: t("editTitle") };
}

export default async function ScheduleEditPage({ params, searchParams }: PageProps<"/availability/[id]">) {
  const [{ id }, { sheet }] = await Promise.all([params, searchParams]);
  return <SchedulePage id={id} sheet={typeof sheet === "string" ? sheet : undefined} />;
}
