import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { withLangParam } from "@/lib/i18n/links";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("auth.metadata"))("checkEmail") };
}

export default async function CheckEmailPage({ searchParams }: PageProps<"/check-email">) {
  const [{ email, lang }, t] = await Promise.all([searchParams, getTranslations("auth.checkEmail")]);
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h1 data-type-exception className="text-xl font-semibold">{t("title")}</h1>
        </CardTitle>
        <CardDescription>
          {typeof email === "string"
            ? t.rich("sentTo", { email, b: (chunks) => <strong className="text-foreground">{chunks}</strong> })
            : t("sent")}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild variant="link" className="px-0">
          <Link href={withLangParam("/login", typeof lang === "string" ? lang : null)}>{t("back")}</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
