import { and, asc, eq, isNull, notExists } from "drizzle-orm";
import { MailPlus, UserPlus } from "lucide-react";
import Link from "next/link";
import { revalidatePath } from "next/cache";
import { getLocale, getTranslations } from "next-intl/server";
import { BarLabel } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { type Database, getDb } from "@/db/client";
import { membership, user as userTable } from "@/db/schema";
import { setMemberAttributesAction } from "@/features/attributes/server/actions";
import { listAttributes, listMemberAttributes } from "@/features/attributes/server/service";
import { requireUser } from "@/lib/auth/session";
import { type Cipher, cipherFromEnv } from "@/lib/crypto/encryption";
import { requestTime } from "@/lib/clock";
import { getEnv } from "@/lib/env";
import { enqueue } from "@/lib/jobs/enqueue";
import { sealEmail } from "@/lib/jobs/queues";
import { MAX_CSV_BYTES } from "../invites";
import { TeamError } from "../server/access";
import { addMemberAction, cancelInvitationAction, inviteMemberAction, removeMemberAction, setManagerAction } from "../server/actions";
import { sessionActor, type TeamActor } from "../server/actor";
import { createInviteLinkAction, revokeInviteLinkAction } from "../server/invite-actions";
import { invitationEmail } from "../server/invitation-email";
import { importInvitesCsv, listInviteLinks } from "../server/invites";
import { listInvitations, listMembers } from "../server/service";
import type { CsvOutcome } from "./csv-invite";
import { InvitationsList } from "./invitations-list";
import { InviteLinks } from "./invite-links";
import { InviteSheet } from "./invite-sheet";
import { AddMemberSheet, type AttributeField, type Candidate, MembersPanel, MemberAttributesSheet, type MemberValue } from "./members-panel";
import type { MemberView } from "./members-table";
import { type TeamPanel, type TeamTabContext, teamTabHref, type TeamViewer } from "./team-tabs";

/**
 * The team page's Members tab (rules 2, 13 and 14). Everyone who opens the page (admins and the
 * team's managers) sees the table: Name, Email, Manager and the members' attribute values, and
 * sets those values. An admin decides who is in the team: Add member and Invite in the top bar,
 * Make manager, Not a manager and Remove in a row's ⋮, and under the table the pending email
 * invitations and the invite links. Every action is checked again on the server.
 */

/** The team's attributes, as the Members tab shows and edits them. */
export type AttributeDef = AttributeField & { slug: string };

/**
 * The team's attributes in their order and each member's values by user id (a member without
 * values is absent). Needs "manage" on the team, which both viewers of the tab have.
 */
export async function memberAttributeData(
  db: Database,
  actor: TeamActor,
  teamId: string,
): Promise<{ attributes: AttributeDef[]; valuesByMember: Record<string, MemberValue[]> }> {
  const [attributes, members] = await Promise.all([listAttributes(db, actor, teamId), listMemberAttributes(db, actor, teamId)]);
  return {
    attributes: attributes.map((a) => ({ id: a.id, name: a.name, slug: a.slug, type: a.type, options: a.options })),
    valuesByMember: Object.fromEntries(members.filter((m) => m.values.length > 0).map((m) => [m.userId, m.values])),
  };
}

/** What the tab shows a viewer; the admin's parts are empty for a manager and never loaded for one. */
export type MembersData = {
  members: Omit<MemberView, "attributes">[];
  attributes: AttributeDef[];
  valuesByMember: Record<string, MemberValue[]>;
  invitations: { id: string; email: string; expiresAt: Date }[];
  links: { id: string; url: string; expiresAt: Date; createdAt: Date; uses: number; maxUses: number | null }[];
  /** Accounts an admin can add: active, not in the team, by name. Only loaded while Add member is open. */
  candidates: Candidate[];
};

const MAX_CANDIDATES = 1000;

/** Active accounts that are not in the team, for Add member. */
async function candidatesFor(db: Database, teamId: string): Promise<Candidate[]> {
  return db
    .select({ id: userTable.id, name: userTable.name, email: userTable.email })
    .from(userTable)
    .where(
      and(
        isNull(userTable.disabledAt),
        notExists(db.select({ one: membership.userId }).from(membership).where(and(eq(membership.teamId, teamId), eq(membership.userId, userTable.id)))),
      ),
    )
    .orderBy(asc(userTable.name), asc(userTable.email))
    .limit(MAX_CANDIDATES);
}

export async function loadMembers(
  db: Database,
  actor: TeamActor,
  viewer: TeamViewer,
  teamId: string,
  options: { cipher: Cipher; appUrl: string; candidates?: boolean },
): Promise<MembersData> {
  const [people, { attributes, valuesByMember }] = await Promise.all([listMembers(db, actor, teamId), memberAttributeData(db, actor, teamId)]);
  const members = people.map((p) => ({ userId: p.userId, name: p.name, email: p.email, isManager: p.isManager }));
  if (!viewer.admin) return { members, attributes, valuesByMember, invitations: [], links: [], candidates: [] };
  const [invitations, links, candidates] = await Promise.all([
    listInvitations(db, actor, teamId),
    listInviteLinks(db, options.cipher, actor, teamId, options.appUrl),
    options.candidates ? candidatesFor(db, teamId) : [],
  ]);
  return {
    members,
    attributes,
    valuesByMember,
    invitations: invitations.map((i) => ({ id: i.id, email: i.email, expiresAt: i.expiresAt })),
    links: links.map((l) => ({ id: l.id, url: l.url, expiresAt: l.expiresAt, createdAt: l.createdAt, uses: l.uses, maxUses: l.maxUses })),
    candidates,
  };
}

/**
 * A member's values in the table's cell: per attribute its value or picked options, the
 * attributes apart by "·", and each attribute's name with its values in the tooltip.
 */
function AttributeValues({ attributes, values }: { attributes: readonly AttributeDef[]; values: readonly MemberValue[] }) {
  const shown = attributes.flatMap((a) => {
    const mine = values.filter((v) => v.attributeId === a.id);
    const text = mine.flatMap((v) => (v.optionId ? (a.options.find((o) => o.id === v.optionId)?.value ?? []) : v.value ? [v.value] : []));
    return text.length ? [{ name: a.name, text: text.join(", ") }] : [];
  });
  if (!shown.length) return null;
  return (
    <span className="min-w-0 truncate" title={shown.map((s) => `${s.name}: ${s.text}`).join("\n")}>
      {shown.map((s) => s.text).join(" · ")}
    </span>
  );
}

/** A link's state: open, past its expiry, or out of uses. */
export function linkState(link: { expiresAt: Date; uses: number; maxUses: number | null }, now: number): "open" | "expired" | "used-up" {
  if (link.expiresAt.getTime() <= now) return "expired";
  if (link.maxUses !== null && link.uses >= link.maxUses) return "used-up";
  return "open";
}

const WAYS = ["email", "link", "csv"] as const;
const wayFrom = (value: string | undefined) => WAYS.find((w) => w === value) ?? "email";

export async function membersTab({ db, actor, viewer, team, user, query, appUrl }: TeamTabContext): Promise<TeamPanel> {
  const addOpen = viewer.admin && query.sheet === "add";
  const [t, locale, data] = await Promise.all([
    getTranslations("teamMembers.tab"),
    getLocale(),
    loadMembers(db, actor, viewer, team.id, { cipher: cipherFromEnv(getEnv()), appUrl, candidates: addOpen }),
  ]);
  const date = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric", timeZone: user.timeZone });
  const now = requestTime();
  const tabHref = teamTabHref(team.id, "members");
  const hasAttributes = data.attributes.length > 0;

  const content = (
    <>
      <section aria-labelledby="members-heading" className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="members-heading" className="text-sm font-semibold">
            {t("title")}
          </h2>
          <p className="text-sm text-muted-foreground">{viewer.admin ? t("descriptionAdmin") : t("descriptionManager")}</p>
        </div>
        <MembersPanel
          teamName={team.name}
          members={data.members.map((m) => ({
            ...m,
            attributes: <AttributeValues attributes={data.attributes} values={data.valuesByMember[m.userId] ?? []} />,
          }))}
          selfId={user.id}
          attributesHref={hasAttributes ? `${tabHref}&memberAttributes=` : undefined}
          actions={viewer.admin ? { setManager: setManagerAction.bind(null, team.id), remove: removeMemberAction.bind(null, team.id) } : undefined}
        />
      </section>
      {viewer.admin && (
        <>
          <InvitationsList
            invitations={data.invitations.map((i) => ({ id: i.id, email: i.email, until: date.format(i.expiresAt) }))}
            cancel={cancelInvitationAction.bind(null, team.id)}
          />
          <InviteLinks
            links={data.links.map((l) => ({
              id: l.id,
              url: l.url,
              expires: date.format(l.expiresAt),
              created: date.format(l.createdAt),
              uses: l.uses,
              maxUses: l.maxUses,
              state: linkState(l, now),
            }))}
            revoke={revokeInviteLinkAction.bind(null, team.id)}
          />
        </>
      )}
    </>
  );

  const actions: TeamPanel["actions"] = viewer.admin
    ? {
        "add-member": (
          <Button size="bar" asChild>
            <Link href={`${tabHref}&sheet=add`} scroll={false}>
              <UserPlus aria-hidden />
              <BarLabel>{t("addMember")}</BarLabel>
            </Link>
          </Button>
        ),
        invite: (
          <Button size="bar" variant="outline" asChild>
            <Link href={`${tabHref}&sheet=invite`} scroll={false}>
              <MailPlus aria-hidden />
              <BarLabel>{t("invite")}</BarLabel>
            </Link>
          </Button>
        ),
      }
    : undefined;

  let sheet: TeamPanel["sheet"];
  const editing = hasAttributes && query.memberAttributes ? data.members.find((m) => m.userId === query.memberAttributes) : undefined;
  if (addOpen) {
    sheet = <AddMemberSheet candidates={data.candidates} add={addMemberAction.bind(null, team.id)} closeHref={tabHref} />;
  } else if (viewer.admin && query.sheet === "invite") {
    sheet = (
      <InviteSheet
        how={wayFrom(query.how)}
        wayHref={`${tabHref}&sheet=invite&how=`}
        closeHref={tabHref}
        actions={{
          email: inviteMemberAction.bind(null, team.id),
          link: createInviteLinkAction.bind(null, team.id),
          csv: importCsvInvitesAction.bind(null, team.id),
        }}
      />
    );
  } else if (editing) {
    sheet = (
      <MemberAttributesSheet
        key={editing.userId}
        name={editing.name}
        attributes={data.attributes}
        values={data.valuesByMember[editing.userId] ?? []}
        save={setMemberAttributesAction.bind(null, team.id, editing.userId)}
        closeHref={tabHref}
      />
    );
  }

  return { content, actions, sheet };
}

// ------------------------------------------------------------------ the Invite sheet's CSV way

/** The service's reason for a row that is already in the team: that row is skipped, not an error. */
const ALREADY_MEMBER = "Already a member";
const UPLOAD_ERRORS: Partial<Record<TeamError["code"], NonNullable<CsvOutcome["error"]>>> = {
  FORBIDDEN: "forbidden",
  NOT_FOUND: "gone",
  EMAIL_NOT_VERIFIED: "notVerified",
};

/**
 * Invites everyone in an uploaded CSV file (admins only, checked by the service) and says what
 * happened to each row: invited, skipped (already in the team) or an error, with its line.
 */
export async function importCsvInvitesAction(teamId: string, _prev: CsvOutcome, formData: FormData): Promise<CsvOutcome> {
  "use server";
  const signedIn = await requireUser();
  const none = { invited: [], skipped: [], errors: [] };
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { status: "error", error: "noFile", ...none };
  if (file.size > MAX_CSV_BYTES) return { status: "error", error: "tooLarge", ...none };
  const text = await file.text();
  let result: Awaited<ReturnType<typeof importInvitesCsv>>;
  try {
    result = await importInvitesCsv(getDb(), sessionActor(signedIn), teamId, text, Date.now());
  } catch (error) {
    if (error instanceof TeamError && UPLOAD_ERRORS[error.code]) return { status: "error", error: UPLOAD_ERRORS[error.code], ...none };
    throw error;
  }
  const env = getEnv();
  const cipher = cipherFromEnv(env);
  for (const invite of result.invited) await enqueue("emailSend", sealEmail(cipher, invitationEmail(env, invite, invite.email)));
  revalidatePath(`/teams/${teamId}`);
  return {
    status: "done",
    invited: result.invited.map((i) => i.email),
    skipped: result.failed.flatMap((f) => (f.message === ALREADY_MEMBER && f.email ? [{ line: f.line, email: f.email, reason: f.message }] : [])),
    errors: result.failed.filter((f) => f.message !== ALREADY_MEMBER || !f.email).map((f) => ({ line: f.line, email: f.email, message: f.message })),
  };
}
