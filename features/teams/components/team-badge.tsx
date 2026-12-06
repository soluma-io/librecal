import { Users } from "lucide-react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/cn";

/** Marks a booking of a team event type (collective, round robin) with its team's name. */
export function TeamBadge({ name, className }: { name: string; className?: string }) {
  const t = useTranslations("teams.badge");
  return (
    <Badge variant="chip" className={cn("max-w-40 gap-1", className)}>
      <Users className="size-3 shrink-0" aria-hidden />
      <span className="sr-only">{t("team")} </span>
      <span className="truncate">{name}</span>
    </Badge>
  );
}
