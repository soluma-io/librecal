import { AppWindow, Brush, Calendar, CalendarDays, Clock, House, LayoutGrid, type LucideIcon, Mail, Palette, Route, Server, ShieldCheck, Users, Webhook } from "lucide-react";
import type { NavIcon } from "@/features/dashboard/nav";

/** One glyph per place: the panel item and the top bar that names it use the same one. */
export const NAV_ICONS: Record<NavIcon, LucideIcon> = {
  home: House, bookings: CalendarDays, "event-types": LayoutGrid, availability: Clock, teams: Users, "routing-forms": Route,
  calendars: Calendar, webhooks: Webhook, apps: AppWindow, overview: ShieldCheck, users: Users, branding: Brush,
  theme: Palette, emails: Mail, platform: Server,
};
