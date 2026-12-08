import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { getDb } from "@/db/client";
import { NewRoutingFormView } from "@/features/routing-forms/components/form-page";
import { requireUser } from "@/lib/auth/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("routingForms.newPage");
  return { title: t("title") };
}

/** A new routing form of the person's own. A team's new form is made under its team. */
export default async function NewRoutingFormPage() {
  const index = await getTranslations("routingForms.index");
  const user = await requireUser();
  return <NewRoutingFormView db={getDb()} userId={user.id} teamId={null} place={{ icon: "routing-forms", title: index("title"), href: "/routing-forms", crumbs: [] }} />;
}
