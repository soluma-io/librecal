import { AppWindow, Blocks, Brush, Calendar, CalendarDays, Clock, House, LayoutGrid, type LucideIcon, ShieldCheck, UserRound, Users, Webhook } from "lucide-react";
import type { NavIcon } from "@/features/dashboard/nav";

/** One glyph per place: the panel item and the top bar that names it use the same one. */
export const NAV_ICONS: Record<NavIcon, LucideIcon> = {
  home: House, bookings: CalendarDays, "event-types": LayoutGrid, availability: Clock, teams: Users,
  calendars: Calendar, webhooks: Webhook, apps: AppWindow, users: UserRound, branding: Brush, integrations: Blocks,
  security: ShieldCheck,
};
