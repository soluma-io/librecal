import { Plus } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

/**
 * The top bar's one primary action (layout standard B): "+ <object>", dark, always opening the side
 * panel "New <object>" (or the page that stands for it). N presses it when nothing is being typed.
 */
/** On a phone the bar's "+ Object" is its icon alone; the word stays its name for assistive technology. */
export const PHONE_ICON_ONLY = "max-medium:size-8 max-medium:px-0 max-medium:[&_svg]:size-4";
export const PhoneLabel = ({ children }: { children: string }) => <span className="max-medium:sr-only">{children}</span>;

export function PrimaryAction({ href, label, onClick }: { href?: string; label: string; onClick?: () => void }) {
  if (href) {
    return (
      <Button asChild size="primary" data-primary-action="" className={PHONE_ICON_ONLY}>
        <Link href={href} scroll={false} aria-keyshortcuts="N">
          <Plus aria-hidden strokeWidth={2.25} />
          <PhoneLabel>{label}</PhoneLabel>
        </Link>
      </Button>
    );
  }
  return (
    <Button type="button" size="primary" data-primary-action="" aria-keyshortcuts="N" onClick={onClick} className={PHONE_ICON_ONLY}>
      <Plus aria-hidden strokeWidth={2.25} />
      <PhoneLabel>{label}</PhoneLabel>
    </Button>
  );
}
