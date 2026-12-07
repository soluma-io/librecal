import { Plus } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { BarLabel } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { type TeamPanel, type TeamTabContext, teamTabHref } from "@/features/teams/components/team-tabs";
import { listAttributes } from "../server/service";
import { toDef } from "./attribute-draft";
import { NewAttributeSheet } from "./attribute-sheet";
import { AttributesList } from "./attributes-list";
import { AttributesCsvItems, AttributesExportError } from "./attributes-menu";
import { ImportAttributesSheet } from "./import-sheet";

/** The tab's own addresses: the list, its two sheets (`?attributes=new|import`), an attribute's page. */
export const attributesHref = (teamId: string) => teamTabHref(teamId, "attributes");
export const newAttributeHref = (teamId: string) => `${attributesHref(teamId)}&attributes=new`;
export const importAttributesHref = (teamId: string) => `${attributesHref(teamId)}&attributes=import`;
export const attributeHref = (teamId: string, id: string) => `/teams/${teamId}/attributes/${encodeURIComponent(id)}`;

/**
 * Team page > Attributes, for an admin and the team's managers alike (both may change them; the
 * service checks "manage"): the team's attributes as a table, a row opening the attribute's own
 * page. New attribute (a sheet) in the top bar; Import CSV and Export CSV at the top of the
 * team's ⋮. Members' values are set from the Members tab (`MemberAttributesSheet`).
 */
export async function attributesTab({ db, actor, team, query }: TeamTabContext): Promise<TeamPanel> {
  const [t, views] = await Promise.all([getTranslations("attributes.tab"), listAttributes(db, actor, team.id)]);
  const attributes = views.map(toDef);
  const list = attributesHref(team.id);
  const sheet =
    query.attributes === "new" ? (
      <NewAttributeSheet teamId={team.id} closeHref={list} />
    ) : query.attributes === "import" ? (
      <ImportAttributesSheet teamId={team.id} keys={attributes.map((a) => a.slug)} closeHref={list} />
    ) : undefined;
  return {
    content: <AttributesList attributes={attributes} hrefFor={(id) => attributeHref(team.id, id)} />,
    actions: {
      "attributes-menu": (
        <>
          <Button size="bar" asChild>
            <Link href={newAttributeHref(team.id)} scroll={false}>
              <Plus aria-hidden />
              <BarLabel>{t("newAttribute")}</BarLabel>
            </Link>
          </Button>
          <AttributesExportError />
        </>
      ),
    },
    menuItems: <AttributesCsvItems teamId={team.id} importHref={importAttributesHref(team.id)} />,
    sheet,
  };
}
