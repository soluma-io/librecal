import type { Metadata } from "next";
import { SchedulePage } from "./schedule-page";

export const metadata: Metadata = { title: "Availability" };

export default async function AvailabilityPage({ searchParams }: PageProps<"/availability">) {
  const { sheet } = await searchParams;
  return <SchedulePage sheet={typeof sheet === "string" ? sheet : undefined} />;
}
