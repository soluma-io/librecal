import { cn } from "@/lib/cn";

/** The person's picture, else their initials on a round tile (24 px unless sized). */
export function ProfilePicture({ name, image, className }: { name: string; image: string | null; className?: string }) {
  const letters = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";
  if (image) {
    // eslint-disable-next-line @next/next/no-img-element -- a provider's avatar URL, any host
    return <img src={image} alt={""} className={cn("size-6 shrink-0 rounded-full object-cover", className)} />;
  }
  return (
    <span aria-hidden className={cn("grid size-6 shrink-0 place-items-center rounded-full bg-foreground text-[10px] font-semibold text-background", className)}>
      {letters}
    </span>
  );
}
