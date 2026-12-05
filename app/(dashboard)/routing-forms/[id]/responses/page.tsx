import { redirect } from "next/navigation";

/** The responses live on the form's Responses tab. */
export default async function RoutingResponsesPage({ params }: PageProps<"/routing-forms/[id]/responses">) {
  const { id } = await params;
  redirect(`/routing-forms/${id}?tab=responses`);
}
