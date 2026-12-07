import { Plus } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { BarLabel } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { type TeamPanel, type TeamTabContext, teamTabHref } from "@/features/teams/components/team-tabs";
import { listAttributes } from "../server/service";
import { toDef } from "./attribute-draft";
import { AttributeSheet } from "./attribute-sheet";
import { AttributesList } from "./attributes-list";
import { AttributesMenu } from "./attributes-menu";
import { ImportAttributesSheet } from "./import-sheet";

/** The tab's own addresses: the list, an attribute (`new` for a new one), the import sheet. */
export const attributesHref = (teamId: string) => teamTabHref(teamId, "attributes");
export const attributeHref = (teamId: string, id: string) => `${attributesHref(teamId)}&attribute=${encodeURIComponent(id)}`;
export const importAttributesHref = (teamId: string) => `${attributesHref(teamId)}&attributes=import`;

/**
 * Team page > Attributes, for an admin and the team's managers alike (both may change them; the
 * service checks "manage"): the team's attributes as a table, a row opening its sheet; New
 * attribute and a ⋮ with Import CSV and Export CSV in the top bar. Members' values are set from
 * the Members tab (`MemberAttributesSheet`).
 */
export async function attributesTab({ db, actor, team, query }: TeamTabContext): Promise<TeamPanel> {
  const [t, views] = await Promise.all([getTranslations("attributes.tab"), listAttributes(db, actor, team.id)]);
  const attributes = views.map(toDef);
  const list = attributesHref(team.id);
  const open = query.attribute;
  const current = open && open !== "new" ? attributes.find((a) => a.id === open) : undefined;
  const sheet =
    open === "new" || current ? (
      <AttributeSheet key={current?.id ?? "new"} teamId={team.id} attribute={current ?? null} closeHref={list} />
    ) : query.attributes === "import" ? (
      <ImportAttributesSheet teamId={team.id} keys={attributes.map((a) => a.slug)} closeHref={list} />
    ) : undefined;
  return {
    content: <AttributesList attributes={attributes} hrefFor={(id) => attributeHref(team.id, id)} />,
    actions: {
      "attributes-menu": (
        <>
          <Button size="bar" asChild>
            <Link href={attributeHref(team.id, "new")} scroll={false}>
              <Plus aria-hidden />
              <BarLabel>{t("newAttribute")}</BarLabel>
            </Link>
          </Button>
          <AttributesMenu teamId={team.id} importHref={importAttributesHref(team.id)} />
        </>
      ),
    },
    sheet,
  };
}
