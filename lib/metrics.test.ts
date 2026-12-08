import { describe, expect, it } from "vitest";
import { gauge, Histogram, renderMetrics } from "./metrics";

describe("metrics", () => {
  it("renders a cumulative Prometheus histogram", () => {
    const h = new Histogram("x_seconds", "X");
    h.observe(0.04);
    h.observe(0.25);
    h.observe(7);
    const text = h.render();
    expect(text).toContain('x_seconds_bucket{le="0.05"} 1');
    expect(text).toContain('x_seconds_bucket{le="0.3"} 2');
    expect(text).toContain('x_seconds_bucket{le="+Inf"} 3');
    expect(text).toContain("x_seconds_count 3");
    expect(text).toContain("# TYPE x_seconds histogram");
  });

  it("renders gauges with escaped labels", () => {
    expect(gauge("q", "Queue", [{ labels: { name: 'a"b' }, value: 2 }, { value: 1 }])).toBe(
      ['# HELP q Queue', "# TYPE q gauge", 'q{name="a\\"b"} 2', "q 1"].join("\n"),
    );
  });

  it("publishes every metric under its meetpad_ name and, for one release, its older opencalendar_ name", () => {
    const latency = new Histogram("meetpad_slot_request_duration_seconds", "Slot API request duration");
    latency.observe(0.04);
    const text = renderMetrics({
      bookings: [{ status: "accepted", n: 3 }],
      queues: [{ name: "email.send", state: "failed", n: 1 }],
      syncErrors: 2,
      invalidCredentials: 4,
      slotLatency: latency,
    });
    for (const prefix of ["meetpad_", "opencalendar_"]) {
      expect(text).toContain(`${prefix}bookings{status="accepted"} 3`);
      expect(text).toContain(`${prefix}job_queue_jobs{queue="email.send",state="failed"} 1`);
      expect(text).toContain(`${prefix}calendar_sync_errors 2`);
      expect(text).toContain(`${prefix}invalid_credentials 4`);
      expect(text).toContain(`${prefix}slot_request_duration_seconds_count 1`);
    }
    expect(text).toContain("# HELP opencalendar_bookings Bookings by status (deprecated alias of meetpad_*, removed in 0.22)");
    expect(text).toContain("# HELP meetpad_bookings Bookings by status\n");
    expect(text.indexOf("meetpad_bookings")).toBeLessThan(text.indexOf("opencalendar_bookings"));
    expect(text.endsWith("\n")).toBe(true);
  });
});
