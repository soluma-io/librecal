import type { ReactNode } from "react";
import { type Crumb, PageHeader } from "@/components/page-header";
import { PageFrame, type PageKind } from "@/components/shell/page-frame";

/**
 * One Settings page. The sidebar is the Settings nav here (it names the sections), so the page has
 * the app's one frame: the top bar naming the section with its icon ("Users / Ana Ruiz", the page's
 * "+ <object>" and ⋮), the page's own tabs, then its content at the page's width. Configuration
 * pages keep their look: stacked sections in a 760 px column.
 */
export function SettingsFrame({ crumbs = [], actions, tabs, footer, sectionHref, kind = "form", sheet, children }: {
  /** Levels below the section (a user's page: the user). */
  crumbs?: Crumb[];
  actions?: ReactNode;
  /** A page's own tabs (Branding: General, Theme, Emails), under the top bar. */
  tabs?: ReactNode;
  /** An editor's SaveFooter, pinned to the foot of the page. */
  footer?: ReactNode;
  /** Where the section's name leads on a sub-page, when not to the section itself (an app: its tab). */
  sectionHref?: string;
  /** `list` for a table or a list (Users, the audit log, Integrations); configuration pages are `form`. */
  kind?: PageKind;
  sheet?: ReactNode;
  children: ReactNode;
}) {
  return (
    <PageFrame kind={kind} header={<PageHeader crumbs={crumbs} placeHref={sectionHref} actions={actions} />} tabs={tabs} footer={footer} sheet={sheet}>
      {children}
    </PageFrame>
  );
}
