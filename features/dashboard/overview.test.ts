import { describe, expect, it } from "vitest";
import {
  bookedMinutes,
  dayGroups,
  greeting,
  hoursSummary,
  locationMessage,
  locationSummary,
  minutesText,
  meetingJoinUrl,
  nextOverride,
  type OverviewBooking,
  relativeStart,
  todaySummary,
  weekDelta,
  weekWindow,
  weekdayChips,
  workingDaysLabel,
  stepsLeft,
} from "./overview";

const TZ = "Europe/Istanbul"; // UTC+3, no DST
const at = (iso: string) => Date.parse(iso);
const NOW = at("2026-09-29T11:05:00Z"); // Tue 29 Sep, 14:05 in Istanbul

const booking = (start: string, minutes: number, extra: Partial<OverviewBooking> = {}): OverviewBooking => ({
  id: start,
  uid: `uid-${start}`,
  status: "accepted",
  startAt: at(start),
  endAt: at(start) + minutes * 60_000,
  eventTitle: "Product demo",
  teamName: null,
  attendeeName: "Maya Chen",
  locationKind: "jitsi",
  locationValue: "https://meet.jit.si/oc-abc",
  ...extra,
});

describe("greeting", () => {
  it("follows the local hour", () => {
    expect(greeting(at("2026-09-29T03:00:00Z"), TZ)).toEqual({ key: "greeting.morning" });
    expect(greeting(NOW, TZ)).toEqual({ key: "greeting.afternoon" });
    expect(greeting(at("2026-09-29T16:00:00Z"), TZ)).toEqual({ key: "greeting.evening" });
    expect(greeting(at("2026-09-29T23:00:00Z"), TZ)).toEqual({ key: "greeting.evening" });
  });
});

describe("relativeStart", () => {
  it("describes how soon a meeting starts", () => {
    const wait = (ms: number, locale?: string) => relativeStart(NOW + ms, NOW, locale).values?.duration;
    expect(wait(25 * 60_000)).toBe("25 min");
    expect(wait(30_000)).toBe("1 min");
    expect(wait(120 * 60_000)).toBe("2 h");
    expect(wait(95 * 60_000)).toBe("1 h 35 min");
    expect(relativeStart(NOW + 25 * 60_000, NOW).key).toBe("startsIn");
    expect(relativeStart(NOW - 60_000, NOW)).toEqual({ key: "startsNow" });
  });

  it("writes the wait with Intl in another language", () => {
    expect(relativeStart(NOW + 95 * 60_000, NOW, "de").values?.duration).toMatch(/1\s*Std\.?\s*35\s*Min/);
  });
});

describe("bookedMinutes", () => {
  it("formats a total as hours and minutes", () => {
    expect(bookedMinutes(135)).toBe("2 h 15 min");
    expect(bookedMinutes(60)).toBe("1 h");
    expect(bookedMinutes(45)).toBe("45 min");
    expect(bookedMinutes(0)).toBe("0 min");
    expect(bookedMinutes(135, "de")).toMatch(/2\s*Std\.?\s*15\s*Min/);
  });
});

describe("minutesText", () => {
  it("keeps the English short form and follows Intl elsewhere", () => {
    expect(minutesText(30)).toBe("30 min");
    expect(minutesText(90)).toBe("90 min");
    expect(minutesText(90, "de")).toMatch(/90\s*Min/);
  });
});

describe("dayGroups", () => {
  it("splits bookings into today and tomorrow in the host's time zone", () => {
    const groups = dayGroups(
      [
        booking("2026-09-29T11:30:00Z", 30),
        booking("2026-09-29T20:30:00Z", 30), // 23:30 Istanbul, still today
        booking("2026-09-29T21:30:00Z", 30), // 00:30 Istanbul, tomorrow
      ],
      NOW,
      TZ,
    );
    expect(groups.map((g) => [g.day, g.bookings.length])).toEqual([
      ["today", 2],
      ["tomorrow", 1],
    ]);
    expect(groups[0].date).toEqual({ year: 2026, month: 9, day: 29 });
  });

  it("omits empty days", () => {
    expect(dayGroups([booking("2026-09-30T08:00:00Z", 30)], NOW, TZ).map((g) => g.day)).toEqual(["tomorrow"]);
    expect(dayGroups([], NOW, TZ)).toEqual([]);
  });
});

describe("todaySummary", () => {
  it("counts today's meetings and points at the next one", () => {
    const today = [booking("2026-09-29T08:00:00Z", 30), booking("2026-09-29T11:30:00Z", 30), booking("2026-09-29T13:00:00Z", 15)];
    expect(todaySummary(today, NOW)).toEqual({ key: "summary.next", values: { count: 3, wait: "25 minutes" } });
  });

  it("handles a meeting in progress, one meeting, and a free day", () => {
    expect(todaySummary([booking("2026-09-29T11:00:00Z", 30)], NOW)).toEqual({ key: "summary.live", values: { count: 1 } });
    expect(todaySummary([booking("2026-09-29T13:05:00Z", 30)], NOW)).toEqual({ key: "summary.next", values: { count: 1, wait: "2 hours" } });
    expect(todaySummary([booking("2026-09-29T06:00:00Z", 30)], NOW)).toEqual({ key: "summary.done", values: { count: 1 } });
    expect(todaySummary([], NOW)).toEqual({ key: "summary.none" });
  });
});

describe("weekWindow", () => {
  it("starts on the host's first weekday at local midnight", () => {
    const monday = weekWindow(NOW, TZ, 1);
    expect(new Date(monday.start).toISOString()).toBe("2026-09-27T21:00:00.000Z"); // Mon 28 Sep 00:00 Istanbul
    expect(monday.end - monday.start).toBe(7 * 86_400_000);
    expect(monday.start - monday.previousStart).toBe(7 * 86_400_000);
    expect(new Date(weekWindow(NOW, TZ, 0).start).toISOString()).toBe("2026-09-26T21:00:00.000Z"); // Sun 27 Sep
  });
});

describe("weekDelta", () => {
  it("compares with last week", () => {
    expect(weekDelta(12, 8)).toEqual({ message: { key: "delta.more", values: { count: 4 } }, tone: "up" });
    expect(weekDelta(5, 6)).toEqual({ message: { key: "delta.fewer", values: { count: 1 } }, tone: "down" });
    expect(weekDelta(3, 3)).toEqual({ message: { key: "delta.same" }, tone: "flat" });
  });
});

describe("locationSummary", () => {
  it("maps location kinds to an icon and label", () => {
    expect(locationSummary("jitsi", "https://meet.jit.si/x")).toEqual({ icon: "video", label: "Jitsi Meet" });
    expect(locationSummary("phone_attendee", "+905550000000")).toEqual({ icon: "phone", label: "Phone call · +905550000000" });
    expect(locationSummary("in_person", "Kadıköy office")).toEqual({ icon: "pin", label: "In person · Kadıköy office" });
    expect(locationSummary("link", "https://example.com/room")).toEqual({ icon: "video", label: "Meeting link" });
    expect(locationSummary(null, null)).toEqual({ icon: "video", label: "No location" });
  });
});

describe("locationMessage", () => {
  it("names the message and its argument, and leaves brand names as they are", () => {
    expect(locationMessage("jitsi", "https://meet.jit.si/x")).toEqual({ icon: "video", message: { label: "Jitsi Meet" } });
    expect(locationMessage("phone_attendee", "+905550000000")).toEqual({ icon: "phone", message: { key: "location.phoneCallValue", values: { value: "+905550000000" } } });
    expect(locationMessage("phone_host", null)).toEqual({ icon: "phone", message: { key: "location.phoneCall" } });
    expect(locationMessage("in_person", "Kadıköy office")).toEqual({ icon: "pin", message: { key: "location.inPersonValue", values: { value: "Kadıköy office" } } });
    expect(locationMessage("in_person", null).message).toEqual({ key: "location.inPerson" });
    expect(locationMessage("link", "https://example.com/room").message).toEqual({ key: "location.meetingLink" });
    expect(locationMessage("meeting_server", null).message).toEqual({ key: "location.videoCall" });
    expect(locationMessage(null, null).message).toEqual({ key: "location.noLocation" });
  });
});

describe("meetingJoinUrl", () => {
  it("only returns http(s) links", () => {
    expect(meetingJoinUrl("https://meet.jit.si/x")).toBe("https://meet.jit.si/x");
    expect(meetingJoinUrl("+905550000000")).toBeNull();
    expect(meetingJoinUrl("javascript:alert(1)")).toBeNull();
    expect(meetingJoinUrl(null)).toBeNull();
  });
});

describe("weekdayChips", () => {
  it("orders days from the week start and marks working days", () => {
    const rules = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, start: "09:00", end: "17:00" }));
    expect(weekdayChips(rules, 1).map((d) => `${d.letter}${d.on ? "+" : "-"}`)).toEqual(["M+", "T+", "W+", "T+", "F+", "S-", "S-"]);
    expect(weekdayChips(rules, 0)[0]).toEqual({ weekday: 0, letter: "S", name: "Sunday", on: false });
  });
});

describe("hoursSummary", () => {
  it("shows one range when every working day matches", () => {
    const rules = [1, 2, 3].map((weekday) => ({ weekday, start: "09:00", end: "17:00" }));
    expect(hoursSummary(rules)).toBe("09:00 – 17:00");
  });

  it("says when hours vary or are missing", () => {
    expect(hoursSummary([{ weekday: 1, start: "09:00", end: "17:00" }, { weekday: 2, start: "10:00", end: "17:00" }])).toBe("Hours vary by day");
    expect(hoursSummary([{ weekday: 1, start: "09:00", end: "12:00" }, { weekday: 1, start: "13:00", end: "17:00" }])).toBe("Hours vary by day");
    expect(hoursSummary([])).toBeNull();
    expect(hoursSummary([{ weekday: 1, start: "09:00", end: "17:00" }, { weekday: 2, start: "10:00", end: "17:00" }], "Zeiten je nach Tag verschieden")).toBe("Zeiten je nach Tag verschieden");
  });
});

describe("nextOverride", () => {
  it("finds the first override from today on", () => {
    const overrides = [
      { date: "2026-09-20", ranges: [] },
      { date: "2026-10-09", ranges: [{ start: "10:00", end: "12:00" }] },
      { date: "2026-10-02", ranges: [] },
    ];
    expect(nextOverride(overrides, { year: 2026, month: 9, day: 29 })).toEqual({ date: { year: 2026, month: 10, day: 2 }, unavailable: true });
    expect(nextOverride(overrides, { year: 2026, month: 10, day: 3 })).toEqual({ date: { year: 2026, month: 10, day: 9 }, unavailable: false });
    expect(nextOverride(overrides, { year: 2026, month: 11, day: 1 })).toBeNull();
  });
});

describe("workingDaysLabel", () => {
  const rules = (days: number[]) => days.map((weekday) => ({ weekday, start: "09:00", end: "17:00" }));
  it("collapses a run of days into a range", () => {
    expect(workingDaysLabel(rules([1, 2, 3, 4, 5]), 1)).toBe("Mon – Fri");
    expect(workingDaysLabel(rules([0, 1, 2]), 0)).toBe("Sun – Tue");
  });
  it("lists days that aren't a run", () => {
    expect(workingDaysLabel(rules([1, 3, 5]), 1)).toBe("Mon, Wed, Fri");
    expect(workingDaysLabel(rules([2]), 1)).toBe("Tue");
    expect(workingDaysLabel([], 1)).toBe("No working days");
    expect(workingDaysLabel([], 1, "de", "Keine Arbeitstage")).toBe("Keine Arbeitstage");
  });
  it("names the days in the page's language", () => {
    expect(workingDaysLabel(rules([1, 2, 3, 4, 5]), 1, "de")).toBe("Mo – Fr");
    expect(weekdayChips(rules([1]), 1, "de")[0]).toMatchObject({ letter: "M", name: "Montag", on: true });
  });
});

describe("stepsLeft", () => {
  it("passes the remaining setup steps as a count", () => {
    expect(stepsLeft(1)).toEqual({ key: "stepsLeft", values: { count: 1 } });
    expect(stepsLeft(4)).toEqual({ key: "stepsLeft", values: { count: 4 } });
  });
});
