/**
 * Minimal Prometheus text exposition (NFR-010) without dependencies: an in-process latency
 * histogram for the slot API plus gauges computed on scrape by the metrics route.
 */

const BUCKETS = [0.025, 0.05, 0.1, 0.2, 0.3, 0.5, 0.8, 1, 2, 5];

export class Histogram {
  private readonly counts = new Array<number>(BUCKETS.length).fill(0);
  private sum = 0;
  private count = 0;

  constructor(
    readonly name: string,
    readonly help: string,
  ) {}

  observe(seconds: number): void {
    this.sum += seconds;
    this.count += 1;
    BUCKETS.forEach((le, i) => {
      if (seconds <= le) this.counts[i] += 1;
    });
  }

  /** The histogram in the text format, under its own name or another one (an alias). */
  render(name = this.name, help = this.help): string {
    const lines = [`# HELP ${name} ${help}`, `# TYPE ${name} histogram`];
    BUCKETS.forEach((le, i) => lines.push(`${name}_bucket{le="${le}"} ${this.counts[i]}`));
    lines.push(`${name}_bucket{le="+Inf"} ${this.count}`, `${name}_sum ${this.sum}`, `${name}_count ${this.count}`);
    return lines.join("\n");
  }
}

const escapeLabel = (v: string) => v.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n");

export function gauge(name: string, help: string, samples: { labels?: Record<string, string>; value: number }[]): string {
  const lines = [`# HELP ${name} ${help}`, `# TYPE ${name} gauge`];
  for (const s of samples) {
    const labels = s.labels ? `{${Object.entries(s.labels).map(([k, v]) => `${k}="${escapeLabel(v)}"`).join(",")}}` : "";
    lines.push(`${name}${labels} ${s.value}`);
  }
  return lines.join("\n");
}

const globalForMetrics = globalThis as unknown as { __meetpadSlotLatency?: Histogram };

/** The prefix of every metric name. */
export const METRIC_PREFIX = "meetpad_";
/**
 * The prefix before 0.21. Every metric is also published under it, with the same values, so
 * dashboards and alerts keep working for one release; 0.22 drops these aliases.
 */
export const LEGACY_METRIC_PREFIX = "opencalendar_";
const LEGACY_HELP = ` (deprecated alias of ${METRIC_PREFIX}*, removed in 0.22)`;

/** Latency of GET/POST /api/public/slots, observed by the route. */
export function slotLatency(): Histogram {
  globalForMetrics.__meetpadSlotLatency ??= new Histogram(`${METRIC_PREFIX}slot_request_duration_seconds`, "Slot API request duration");
  return globalForMetrics.__meetpadSlotLatency;
}

export type MetricsSnapshot = {
  bookings: { status: string; n: number }[];
  queues: { name: string; state: string; n: number }[];
  syncErrors: number;
  invalidCredentials: number;
  slotLatency: Histogram;
};

/** Every metric family named with `prefix`. */
function families(m: MetricsSnapshot, prefix: string, note: string): string[] {
  return [
    gauge(`${prefix}bookings`, `Bookings by status${note}`, m.bookings.map((r) => ({ labels: { status: r.status }, value: r.n }))),
    gauge(`${prefix}job_queue_jobs`, `Background jobs by queue and state${note}`, m.queues.map((r) => ({ labels: { queue: r.name, state: r.state }, value: r.n }))),
    gauge(`${prefix}calendar_sync_errors`, `Booking references whose sync failed${note}`, [{ value: m.syncErrors }]),
    gauge(`${prefix}invalid_credentials`, `Calendar/video connections needing reconnection${note}`, [{ value: m.invalidCredentials }]),
    m.slotLatency.render(`${prefix}slot_request_duration_seconds`, `Slot API request duration${note}`),
  ];
}

/** The /api/metrics body: the meetpad_* families, then their opencalendar_* aliases. */
export function renderMetrics(m: MetricsSnapshot): string {
  return `${[...families(m, METRIC_PREFIX, ""), ...families(m, LEGACY_METRIC_PREFIX, LEGACY_HELP)].join("\n\n")}\n`;
}
