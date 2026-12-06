import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { SchedulePage } from "./schedule-page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("availability.page");
  return { title: t("title") };
}

export default async function AvailabilityPage({ searchParams }: PageProps<"/availability">) {
  const { sheet } = await searchParams;
  return <SchedulePage sheet={typeof sheet === "string" ? sheet : undefined} />;
}
