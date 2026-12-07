import { Calendar, CalendarDays, Clock, House, LayoutGrid, type LucideIcon, Route, Settings, Users } from "lucide-react";
import type { NavIcon } from "@/features/dashboard/nav";

/** One glyph per place: the sidebar item and the top bar that names it use the same one. */
export const NAV_ICONS: Record<NavIcon, LucideIcon> = {
  home: House, bookings: CalendarDays, "event-types": LayoutGrid, "routing-forms": Route, availability: Clock,
  teams: Users, calendars: Calendar, settings: Settings,
};
