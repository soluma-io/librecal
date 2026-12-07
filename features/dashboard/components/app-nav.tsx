"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV_ICONS } from "@/components/shell/nav-icons";
import { useShell } from "@/components/shell/shell-provider";
import { cn } from "@/lib/cn";
import { isCurrent, type NavNode } from "../nav";

/**
 * One sidebar row (layout standard A2): 28 px (44 on a touch screen), 13 px in from both edges, a 14 px
 * line icon, a 14 px label (semibold when current), the count 12 px bold on the right. The current row
 * has a white fill and the warm bar on its left edge. In the 64 px rail only the icon shows; the label
 * stays as the link's name and its tooltip.
 */
function Row({ node, current }: { node: NavNode; current: boolean }) {
  const { setNavOpen } = useShell();
  const Icon = NAV_ICONS[node.icon];
  return (
    <Link
      href={node.href}
      data-shell="nav-item"
      aria-current={current ? "page" : undefined}
      title={node.label}
      onClick={() => setNavOpen(false)}
      className={cn(
        "relative mx-2 flex h-7 items-center gap-2.5 rounded-md px-[5px] text-[14px] hover:bg-white/60 dark:hover:bg-white/5",
        "pointer-coarse:h-11 pointer-coarse:text-[15px]",
        "group-data-[rail]/panel:wide:max-full:justify-center",
        current && "bg-white font-semibold shadow-[0_0_0_1px_var(--sidebar-border)] dark:bg-white/10",
      )}
    >
      {current && <span aria-hidden className="absolute inset-y-1 left-0 w-[3px] rounded-full bg-gradient-to-b from-[var(--nav-mark-from)] to-[var(--nav-mark-to)]" />}
      <Icon data-icon={node.icon} className="size-3.5 shrink-0 text-muted-foreground pointer-coarse:size-4" strokeWidth={1.75} aria-hidden />
      <span className="flex-1 truncate group-data-[rail]/panel:wide:max-full:sr-only">{node.label}</span>
      {node.count !== undefined && (
        <span className="text-xs font-bold tabular-nums group-data-[rail]/panel:wide:max-full:absolute group-data-[rail]/panel:wide:max-full:top-0 group-data-[rail]/panel:wide:max-full:right-1 group-data-[rail]/panel:wide:max-full:text-[10px] pointer-coarse:text-[13px]">
          {node.count}
          {node.countLabel && <span className="sr-only"> {node.countLabel}</span>}
        </span>
      )}
    </Link>
  );
}

/** A2: the places, one flat list. */
export function AppNav({ nodes }: { nodes: NavNode[] }) {
  const pathname = usePathname();
  return (
    <div className="flex flex-col gap-px">
      {nodes.map((node) => (
        <Row key={node.href} node={node} current={isCurrent(node, { pathname })} />
      ))}
    </div>
  );
}

/** A3: Settings, sized like the places. */
export function SettingsRow({ node }: { node: NavNode }) {
  const pathname = usePathname();
  return <Row node={node} current={isCurrent(node, { pathname })} />;
}
