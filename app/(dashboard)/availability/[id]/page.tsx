import type { Metadata } from "next";
import { SchedulePage } from "../schedule-page";

export const metadata: Metadata = { title: "Edit schedule" };

export default async function ScheduleEditPage({ params, searchParams }: PageProps<"/availability/[id]">) {
  const [{ id }, { sheet }] = await Promise.all([params, searchParams]);
  return <SchedulePage id={id} sheet={typeof sheet === "string" ? sheet : undefined} />;
}
