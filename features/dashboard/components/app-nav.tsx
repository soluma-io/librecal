"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { NAV_ICONS } from "@/components/shell/nav-icons";
import { useShell } from "@/components/shell/shell-provider";
import { cn } from "@/lib/cn";
import { isCurrent, isOpen, type NavNode, type NavSection } from "../nav";

type At = { pathname: string; search: URLSearchParams };

function Item({ node, at, child = false }: { node: NavNode; at: At; child?: boolean }) {
  const { setNavOpen } = useShell();
  const current = isCurrent(node, at);
  const Icon = node.icon ? NAV_ICONS[node.icon] : null;
  return (
    <Link
      href={node.href}
      data-shell="nav-item"
      aria-current={current ? "page" : undefined}
      onClick={() => setNavOpen(false)}
      className={cn(
        "flex h-[var(--shell-item)] items-center gap-2 rounded-md px-2 text-sm hover:bg-sidebar-accent/60",
        child && "pl-8",
        current && "bg-sidebar-accent font-semibold",
      )}
    >
      {Icon && <Icon data-icon={node.icon} className="size-4 shrink-0 stroke-[1.75] text-muted-foreground" aria-hidden />}
      <span className="flex-1 truncate">{node.label}</span>
      {node.mark && <span className="text-xs text-muted-foreground">{node.mark}</span>}
      {node.count !== undefined && (
        <span className="text-xs text-muted-foreground tabular-nums">
          {node.count}
          {node.countLabel && <span className="sr-only"> {node.countLabel}</span>}
        </span>
      )}
      {node.dot && <span role="img" aria-label={node.dot} className="size-1.5 shrink-0 rounded-full bg-attention" />}
    </Link>
  );
}

/** The panel's places; a parent's children show only while it or one of them is current. */
export function AppNav({ sections }: { sections: NavSection[] }) {
  const pathname = usePathname();
  const search = useSearchParams();
  const at = { pathname, search };
  return (
    <div className="flex flex-col">
      {sections.map((section) => (
        <div key={section.label ?? "main"} className={cn("flex flex-col gap-px", section.label && "mt-3")}>
          {section.label && <p className="flex h-7 items-center px-2 text-xs font-medium text-muted-foreground">{section.label}</p>}
          {section.items.map((node) => (
            <div key={node.href} className="flex flex-col gap-px">
              <Item node={node} at={at} />
              {isOpen(node, at) && node.children?.map((c) => <Item key={c.href} node={c} at={at} child />)}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
