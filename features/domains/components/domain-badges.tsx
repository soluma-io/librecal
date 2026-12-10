import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import type { DomainRowView } from "./view";

/**
 * A domain's status as chips: Primary, then its state. The primary that serves shows Primary
 * alone; a domain waiting for its record is a warning, one whose record went missing needs
 * attention (it stops serving at the end of its grace period).
 */
export function DomainBadges({ domain }: { domain: Pick<DomainRowView, "isPrimary" | "state"> }) {
  const t = useTranslations("domains.status");
  const plain = domain.state === "serving" || domain.state === "verified";
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-1">
      {domain.isPrimary && <Badge variant="chip">{t("primary")}</Badge>}
      {!(domain.isPrimary && plain) && (
        <Badge variant={domain.state === "pending" ? "warning" : domain.state === "failing" ? "attention" : "chip"}>{t(domain.state)}</Badge>
      )}
    </span>
  );
}
