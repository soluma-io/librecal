import {
  AppWindow, Building2, Calendar, CalendarDays, CircleHelp, Clock, CreditCard, House, KeyRound, LayoutGrid, type LucideIcon, Palette,
  Route, ScrollText, Settings, ShieldCheck, SlidersHorizontal, User, Users,
} from "lucide-react";
import type { NavIcon } from "@/features/dashboard/nav";

/** One glyph per place and per Settings section: the sidebar row and the top bar that names it use the same one. */
export const NAV_ICONS: Record<NavIcon, LucideIcon> = {
  home: House, bookings: CalendarDays, "event-types": LayoutGrid, "routing-forms": Route, availability: Clock,
  teams: Users, calendars: Calendar, settings: Settings,
  profile: User, preferences: SlidersHorizontal, security: ShieldCheck, integrations: AppWindow, help: CircleHelp,
  general: Building2, users: Users, access: KeyRound, branding: Palette, payments: CreditCard, "audit-log": ScrollText,
};
