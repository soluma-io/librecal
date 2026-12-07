import { Plus } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

/**
 * The top bar's one primary action (layout standard B): "+ <object>", dark, always opening the side
 * panel "New <object>" (or the page that stands for it). N presses it when nothing is being typed.
 */
export function PrimaryAction({ href, label, onClick }: { href?: string; label: string; onClick?: () => void }) {
  if (href) {
    return (
      <Button asChild size="primary" data-primary-action="">
        <Link href={href} scroll={false} aria-keyshortcuts="N">
          <Plus aria-hidden strokeWidth={2.25} />
          {label}
        </Link>
      </Button>
    );
  }
  return (
    <Button type="button" size="primary" data-primary-action="" aria-keyshortcuts="N" onClick={onClick}>
      <Plus aria-hidden strokeWidth={2.25} />
      {label}
    </Button>
  );
}
