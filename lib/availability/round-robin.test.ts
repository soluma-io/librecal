import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { newHostCredit, type RoundRobinCandidate, type RoundRobinOptions, selectRoundRobinHost, selectRoundRobinHostLegacy, withinMaxLead } from "./round-robin";

const c = (userId: string, patch: Partial<RoundRobinCandidate> = {}): RoundRobinCandidate => ({
  userId,
  name: userId.toUpperCase(),
  weight: 100,
  priority: 2,
  recentBookings: 0,
  ...patch,
});

describe("selectRoundRobinHostLegacy (TEAM-005/006)", () => {
  it("picks the lowest weighted load and says why", () => {
    const choice = selectRoundRobinHostLegacy([c("a", { recentBookings: 4 }), c("b", { recentBookings: 3 })], 30);
    expect(choice?.userId).toBe("b");
    expect(choice?.reason).toMatch(/Lowest weighted load: 3 bookings in the last 30 days at weight 100, vs A with 4/);
  });

  it("weights scale the load", () => {
    // a: 4/200 = 0.02, b: 3/100 = 0.03
    expect(selectRoundRobinHostLegacy([c("a", { recentBookings: 4, weight: 200 }), c("b", { recentBookings: 3 })], 30)?.userId).toBe("a");
  });

  it("priority breaks ties, then fewer bookings, then a fixed order", () => {
    const tiedPriority = selectRoundRobinHostLegacy([c("a"), c("b", { priority: 4 })], 30);
    expect(tiedPriority).toMatchObject({ userId: "b", reason: expect.stringMatching(/higher priority \(highest vs medium\)/) });
    // Same load (2/200 = 1/100), same priority: fewer bookings wins.
    expect(selectRoundRobinHostLegacy([c("a", { recentBookings: 2, weight: 200 }), c("b", { recentBookings: 1 })], 30)).toMatchObject({
      userId: "b",
      reason: expect.stringMatching(/fewer bookings/),
    });
    expect(selectRoundRobinHostLegacy([c("b"), c("a")], 30)).toMatchObject({ userId: "a", reason: expect.stringMatching(/fixed order/) });
    expect(selectRoundRobinHostLegacy([c("a", { recentBookings: 1 })], 7)?.reason).toBe("Only available host (1 booking in the last 7 days).");
    expect(selectRoundRobinHostLegacy([], 30)).toBeNull();
  });

  /** Roadmap exit criterion: distribution with weights stays within tolerance over 1,000 bookings. */
  function simulate(weights: Record<string, number>, bookings: number, available: (id: string, i: number) => boolean) {
    const counts: Record<string, number> = Object.fromEntries(Object.keys(weights).map((id) => [id, 0]));
    for (let i = 0; i < bookings; i++) {
      const free = Object.keys(weights).filter((id) => available(id, i));
      const choice = selectRoundRobinHostLegacy(
        free.map((id) => c(id, { weight: weights[id], recentBookings: counts[id] })),
        30,
      );
      if (choice) counts[choice.userId] += 1;
    }
    return counts;
  }

  it("distributes 1,000 bookings in proportion to the weights (always available)", () => {
    const counts = simulate({ a: 100, b: 200, c: 300, d: 400 }, 1000, () => true);
    expect(counts.a).toBeGreaterThanOrEqual(99);
    expect(counts.a).toBeLessThanOrEqual(101);
    expect(counts.b).toBeGreaterThanOrEqual(199);
    expect(counts.c).toBeGreaterThanOrEqual(299);
    expect(counts.d).toBeGreaterThanOrEqual(399);
    expect(counts.a + counts.b + counts.c + counts.d).toBe(1000);
  });

  it("stays within 3 percentage points of the weights when hosts are often busy", () => {
    // Deterministic pseudo-random availability: each host is free ~70% of the time.
    let seed = 42;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const table = Array.from({ length: 1000 }, () => ({ a: rand() < 0.7, b: rand() < 0.7, c: rand() < 0.7 }));
    const counts = simulate({ a: 100, b: 100, c: 200 }, 1000, (id, i) => table[i][id as "a" | "b" | "c"]);
    const total = counts.a + counts.b + counts.c;
    expect(total).toBeGreaterThan(950); // someone is free almost always
    expect(Math.abs(counts.a / total - 0.25)).toBeLessThan(0.03);
    expect(Math.abs(counts.b / total - 0.25)).toBeLessThan(0.03);
    expect(Math.abs(counts.c / total - 0.5)).toBeLessThan(0.03);
  });
});

const opts = (patch: Partial<RoundRobinOptions> = {}): RoundRobinOptions => ({
  ordering: "weighted_load",
  weightsEnabled: true,
  periodLabel: "in the last 30 days",
  ...patch,
});

describe("selectRoundRobinHost v2", () => {
  it("weighted_load: load first, then priority, then least recently booked", () => {
    const r = selectRoundRobinHost([c("a", { recentBookings: 4 }), c("b", { recentBookings: 3 })], opts());
    expect(r?.userId).toBe("b");
    expect(r?.reason).toBe("Lowest weighted load: 3 bookings in the last 30 days at weight 100, vs A with 4 at weight 100.");
    expect(selectRoundRobinHost([c("a"), c("b", { priority: 4 })], opts())?.reason).toMatch(/higher priority \(highest vs medium\)/);
    expect(selectRoundRobinHost([c("a", { lastBookedAt: 5 }), c("b", { lastBookedAt: 9 })], opts())?.reason).toMatch(/booked least recently/);
    expect(selectRoundRobinHost([c("b"), c("a")], opts())?.reason).toMatch(/fixed order/);
    expect(selectRoundRobinHost([c("a")], opts({ periodLabel: "today" }))?.reason).toBe("Only available host (0 bookings today).");
    expect(selectRoundRobinHost([], opts())).toBeNull();
  });

  it("priority_first: a high-priority host wins despite higher load", () => {
    const list = [c("a", { recentBookings: 1 }), c("b", { recentBookings: 9, priority: 4 })];
    const r = selectRoundRobinHost(list, opts({ ordering: "priority_first" }));
    expect(r?.userId).toBe("b");
    expect(r?.reason).toMatch(/^Highest priority first: highest vs A at medium/);
    expect(selectRoundRobinHost(list, opts())?.userId).toBe("a");
  });

  it("priority_first falls back to load, then recency, then id", () => {
    const o = opts({ ordering: "priority_first" });
    expect(selectRoundRobinHost([c("a", { recentBookings: 3 }), c("b", { recentBookings: 1 })], o)?.reason).toMatch(
      /Tied with A on priority; lowest weighted load: 1 booking in the last 30 days at weight 100, vs 3 at weight 100/,
    );
    expect(selectRoundRobinHost([c("a", { lastBookedAt: 2 }), c("b", { lastBookedAt: null })], o)).toMatchObject({
      userId: "b",
      reason: expect.stringMatching(/priority and weighted load; booked least recently/),
    });
    expect(selectRoundRobinHost([c("b"), c("a")], o)?.reason).toMatch(/priority, weighted load and last booking; picked in a fixed order/);
  });

  it("weights off: load is the raw count", () => {
    const list = [c("a", { recentBookings: 4, weight: 1000 }), c("b", { recentBookings: 3, weight: 1 })];
    const off = selectRoundRobinHost(list, opts({ weightsEnabled: false }));
    expect(off?.userId).toBe("b");
    expect(off?.reason).toBe("Lowest load: 3 bookings in the last 30 days, vs A with 4.");
    expect(selectRoundRobinHost(list, opts())?.userId).toBe("a");
  });

  it("lastBookedAt breaks ties, null counts as oldest; credit counts for load", () => {
    expect(selectRoundRobinHost([c("a", { lastBookedAt: 10 }), c("b", { lastBookedAt: 20 })], opts())?.userId).toBe("a");
    expect(selectRoundRobinHost([c("a", { lastBookedAt: 10 }), c("b", { lastBookedAt: null })], opts())?.userId).toBe("b");
    const r = selectRoundRobinHost([c("a", { recentBookings: 2 }), c("b", { creditedBookings: 3 })], opts());
    expect(r?.userId).toBe("a");
    expect(r?.reason).toMatch(/with 3 at weight/);
  });

  it("newHostCredit", () => {
    expect(newHostCredit(90, 100, 300)).toBe(30);
    expect(newHostCredit(0, 100, 300)).toBe(0);
    expect(newHostCredit(10, 100, 0)).toBe(0);
  });

  it("a host joining mid-way is not flooded: credited counts end within +-2", () => {
    const counts: Record<string, number> = { a: 0, b: 0 };
    const last: Record<string, number | null> = { a: null, b: null };
    const credit: Record<string, number> = { a: 0, b: 0 };
    const run = (i: number) => {
      const r = selectRoundRobinHost(
        Object.keys(counts).map((id) => c(id, { recentBookings: counts[id], lastBookedAt: last[id], creditedBookings: credit[id] })),
        opts(),
      );
      counts[r!.userId] += 1;
      last[r!.userId] = i;
    };
    for (let i = 0; i < 150; i++) run(i);
    counts.c = 0;
    last.c = null;
    credit.c = newHostCredit(150, 100, 300);
    expect(credit.c).toBe(50);
    for (let i = 150; i < 300; i++) run(i);
    const total = (id: string) => counts[id] + credit[id];
    expect(Math.abs(total("a") - total("b"))).toBeLessThanOrEqual(2);
    expect(Math.abs(total("a") - total("c"))).toBeLessThanOrEqual(2);
    // Without the credit the newcomer would take all 150; with it, well under.
    expect(counts.c).toBeLessThan(80);
  });

  it("withinMaxLead at its boundaries", () => {
    const list = [c("a", { recentBookings: 2 }), c("b", { recentBookings: 4 }), c("d", { recentBookings: 5 })];
    expect([...withinMaxLead(list, 2, false)].sort()).toEqual(["a", "b"]);
    expect([...withinMaxLead(list, 1, false)]).toEqual(["a"]);
    expect([...withinMaxLead(list, 0, false)]).toEqual(["a"]);
    expect(withinMaxLead(list, null, false).size).toBe(3);
    expect(withinMaxLead([], 1, false).size).toBe(0);
    const w = [c("a", { recentBookings: 2, weight: 200 }), c("b", { recentBookings: 4, weight: 100 })];
    expect([...withinMaxLead(w, 2, true)].sort()).toEqual(["a"]);
    expect([...withinMaxLead(w, 3, true)].sort()).toEqual(["a", "b"]);
    expect([...withinMaxLead([c("a", { creditedBookings: 3 }), c("b")], 2, false)]).toEqual(["b"]);
  });

  const arbCand = fc.record({
    weight: fc.integer({ min: 1, max: 1000 }),
    priority: fc.integer({ min: 0, max: 4 }),
    recentBookings: fc.integer({ min: 0, max: 50 }),
    lastBookedAt: fc.option(fc.integer({ min: 0, max: 100 }), { nil: null }),
    creditedBookings: fc.integer({ min: 0, max: 20 }),
  });
  const arbList = fc.array(arbCand, { minLength: 1, maxLength: 8 }).map((l) => l.map((x, i) => c(`u${i}`, x)));
  const arbOpts = fc.record({
    ordering: fc.constantFrom("weighted_load" as const, "priority_first" as const),
    weightsEnabled: fc.boolean(),
    periodLabel: fc.constant("today"),
  });

  it("property: result is a candidate and independent of input order", () => {
    fc.assert(
      fc.property(arbList, arbOpts, fc.integer(), (list, o, k) => {
        const r = selectRoundRobinHost(list, o)!;
        expect(list.some((x) => x.userId === r.userId)).toBe(true);
        const shift = Math.abs(k) % list.length;
        const rot = list.map((_, i) => list[(i + shift) % list.length]).reverse();
        expect(selectRoundRobinHost(rot, o)?.userId).toBe(r.userId);
      }),
    );
  });
});
