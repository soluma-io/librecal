import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { booking, eventType, payment, user } from "@/db/schema";
import { DELETION_REASON, type DeletionPayments, deleteAccount } from "@/features/account/server/service";
import { queueCreatedEffects } from "@/features/bookings/server/after-create";
import { cancelByAttendee, createBooking } from "@/features/bookings/server/service";
import { DEFAULT_EVENT_TYPE, eventTypeFormSchema } from "@/features/event-types/schemas";
import { createEventType, type EventTypeView, findPublicEventType, findPublicHost, type PublicHost } from "@/features/event-types/server/service";
import type { PaymentConfig } from "@/features/payments/server/config";
import { expirePayment, holdForPayment, sendRefund, startCheckout, type TxEnqueue } from "@/features/payments/server/service";
import { handlePaymentWebhook } from "@/features/payments/server/webhook";
import { ensureDefaultSchedule } from "@/features/schedules/server/service";
import { createMaintenanceHandler, REFUND_NOTICE_RETENTION_MS } from "@/jobs/maintenance";
import { createCipher } from "@/lib/crypto/encryption";
import { emailJobPayload, openEmail } from "@/lib/jobs/queues";
import { stripe } from "@/lib/payments/stripe";
import { createFakeStripe, type FakeStripe } from "./fakes/stripe";
import { resetDatabase, testDatabase } from "./helpers";

/**
 * ADM-006 with PAY-003/004: deleting a host's account cancels as the host. Every upcoming paid
 * booking is refunded in full, every open checkout is closed before the account goes, and the
 * payment rows outlive the account so refunds and Stripe's webhooks still resolve.
 */

const { db, close } = testDatabase();
afterAll(close);

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const NOW = Date.parse("2026-10-01T08:00:00Z");
const MONDAY = Date.parse("2026-10-05T10:00:00Z");
const APP = "https://meet.example";
const cipher = createCipher({ current: Buffer.alloc(32, 7).toString("base64") });

let fake: FakeStripe;
let config: PaymentConfig;
let jobs: { key: string; payload: Record<string, unknown>; options?: { id?: string; startAfter?: Date } }[];
let now: number;
const enqueue: TxEnqueue = async (_tx, key, payload, options) => void jobs.push({ key, payload: payload as Record<string, unknown>, options });
const deps = () => ({ db, cipher, config, fetch: fake.fetch, enqueue, now: () => now, appUrl: APP });
/** What the web process hands the deletion: the queue, and closing a checkout as `payment.expire` does. */
const payments = (): DeletionPayments => ({ enqueue, closeCheckout: (paymentId) => expirePayment(deps(), paymentId), cipher });
const webhook = (req: { body: string; headers: Headers }) => handlePaymentWebhook({ db, cipher, config, enqueue, now: () => now }, req.body, req.headers);

let host: PublicHost;
let paid: EventTypeView;

beforeEach(async () => {
  fake = createFakeStripe();
  config = { adapter: stripe, source: "env", secretKey: "sk_test_x", webhookSecret: fake.secret, mode: "test" };
  jobs = [];
  now = NOW;
  await resetDatabase(db);
  await db.execute(sql`TRUNCATE "booking", "schedule", "event_type", "slot_reservation", "payment", "payment_settings" CASCADE`);
  await db.insert(user).values({ id: "host1", name: "Ada", email: "ada@example.com", username: "ada", emailVerified: true, timeZone: "UTC" });
  await ensureDefaultSchedule(db, "host1", "UTC");
  // A booker cancelling late gets nothing back under this policy; the host's deletion still refunds all.
  await createEventType(
    db,
    "host1",
    eventTypeFormSchema.parse({ ...DEFAULT_EVENT_TYPE, title: "Consultation", slug: "consult", minNoticeMinutes: 0, priceAmount: 5000, priceCurrency: "EUR", refundPolicy: { kind: "none" } }),
  );
  host = (await findPublicHost(db, "ada"))!;
  paid = (await findPublicEventType(db, host.id, "consult"))!;
});

let n = 0;
/** Books like the booking page and opens the checkout. */
async function bookAndCheckout(start: number) {
  const email = `grace${++n}@example.com`;
  const created = await createBooking(db, {
    host,
    eventType: paid,
    start,
    durationMin: 30,
    booker: { name: "Grace", email, timeZone: "UTC", locale: "en" },
    guests: [],
    now,
    onCommit: async (tx, result) => {
      await queueCreatedEffects(tx, result, { cipher, enqueue: (async () => undefined) as never });
      await holdForPayment(tx, enqueue, { bookingId: result.booking.id, provider: "stripe", amount: 5000, currency: "EUR", holdUntil: now + 15 * MIN });
    },
  });
  await startCheckout(deps(), { bookingId: created.booking.id, token: created.token });
  const [row] = await db.select().from(payment).where(eq(payment.bookingId, created.booking.id));
  return { created, payment: row, email };
}

/** …and the booker pays: the signed webhook confirms the booking. */
async function paidBooking(start: number) {
  const made = await bookAndCheckout(start);
  expect((await webhook(fake.pay(made.payment.externalId!, now))).body).toMatchObject({ outcome: "confirmed" });
  return made;
}

const paymentRow = async (id: string) => (await db.select().from(payment).where(eq(payment.id, id)))[0];

/** The emails queued so far, opened as the worker would. */
const emails = () => jobs.filter((j) => j.key === "emailSend").map((j) => ({ id: j.options?.id, ...openEmail(cipher, emailJobPayload.parse(j.payload)) }));
const refundNotice = (to: string, extra: Record<string, unknown> = {}) =>
  expect.objectContaining({
    to,
    template: "booking-cancelled",
    props: expect.objectContaining({ audience: "attendee", title: "Consultation between Ada and Grace", cancelledBy: "system", refund: { amount: 5000, refunded: 5000, currency: "EUR" }, ...extra }),
  });

/** Runs the queued `payment.refund` jobs, as the worker would. */
async function runRefunds() {
  for (const job of jobs.filter((j) => j.key === "paymentRefund")) await sendRefund(deps(), job.payload.paymentId as string);
}

describe("deleting a host with paid upcoming bookings", () => {
  it("refunds each in full, keeps the payment records unlinked, and tells the bookers what goes back", async () => {
    const first = await paidBooking(MONDAY);
    const second = await paidBooking(MONDAY + DAY);
    jobs = [];

    // Cancelled one hour before the start: the booker alone would get nothing back (policy "none").
    now = MONDAY - 60 * MIN;
    const { notify: notified } = await deleteAccount(db, "host1", now, { payments: payments() });

    expect(await db.select().from(user).where(eq(user.id, "host1"))).toHaveLength(0);
    expect(await db.select().from(booking)).toHaveLength(0);
    for (const made of [first, second]) {
      expect(await paymentRow(made.payment.id)).toMatchObject({ bookingId: null, status: "refunded", amount: 5000, refundedAmount: 5000, externalPaymentId: `pi_${made.payment.externalId}` });
    }
    await runRefunds();
    expect(fake.refunds.map((r) => [r.payment_intent, r.amount]).sort()).toEqual(
      [first, second].map((m) => [`pi_${m.payment.externalId}`, 5000]).sort(),
    );
    // The bookers' cancellation emails say the money goes back.
    expect(notified.map((d) => d.payment)).toEqual([
      expect.objectContaining({ status: "refunded", refundedAmount: 5000 }),
      expect.objectContaining({ status: "refunded", refundedAmount: 5000 }),
    ]);
  });

  it("commits each refund with its cancellation, so a deletion that stops part-way leaves none behind", async () => {
    const made = await paidBooking(MONDAY);
    jobs = [];
    const seen: unknown[] = [];
    // Runs right after the cancelling transaction commits, before anything else of the deletion.
    const stop = async (bookingId: string) => {
      seen.push(await paymentRow(made.payment.id), jobs.map((j) => j.key));
      throw Object.assign(new Error("process stopped"), { bookingId });
    };
    await deleteAccount(db, "host1", now, { payments: payments(), cleanupExternal: stop });
    expect(seen).toEqual([expect.objectContaining({ status: "refunded", refundedAmount: 5000 }), ["paymentRefund"]]);
  });

  it("keeps a past paid booking's payment as it was, without a refund", async () => {
    const past = await paidBooking(MONDAY);
    jobs = [];
    now = MONDAY + DAY;
    const { notify: notified } = await deleteAccount(db, "host1", now, { payments: payments() });
    expect(notified).toEqual([]);
    expect(await paymentRow(past.payment.id)).toMatchObject({ bookingId: null, status: "paid", refundedAmount: 0 });
    expect(jobs).toEqual([]);
  });

  it("still decides the refund of a booker's own cancellation whose job never ran, by the policy, however long ago", async () => {
    await db.update(eventType).set({ refundPolicy: { kind: "notice", hours: 48, latePercent: 50 } });
    const made = await paidBooking(MONDAY);
    jobs = [];
    now = MONDAY - 60 * MIN;
    await cancelByAttendee(db, { uid: made.created.booking.uid, token: made.created.token, now });
    // The booking job that would decide it never ran (the worker was down), and the account goes days later.
    now += 3 * DAY;
    await deleteAccount(db, "host1", now, { payments: payments() });
    // The booker cancelled late: half goes back, as the policy says, not the host's full refund.
    expect(await paymentRow(made.payment.id)).toMatchObject({ bookingId: null, status: "partially_refunded", refundedAmount: 2500 });
    await runRefunds();
    expect(fake.refunds.map((r) => r.amount)).toEqual([2500]);
    // The job that would have told the booker finds the booking gone: the deletion tells them.
    expect(emails()).toEqual([
      expect.objectContaining({ to: made.email, template: "booking-cancelled", props: expect.objectContaining({ cancelledBy: "attendee", refund: { amount: 5000, refunded: 2500, currency: "EUR" } }) }),
    ]);
  });
});

describe("deleting a host while a booker is at the checkout", () => {
  it("closes the checkout before the account goes, sends no email, and a payment that still completes is refunded", async () => {
    const open = await bookAndCheckout(MONDAY);
    const { cancelled, notify: notified } = await deleteAccount(db, "host1", now, { payments: payments() });

    expect(cancelled).toBe(1);
    expect(notified).toEqual([]); // the booker never had a confirmation
    expect(fake.sessions.get(open.payment.externalId!)!.status).toBe("expired");
    expect(await paymentRow(open.payment.id)).toMatchObject({ bookingId: null, status: "expired", checkoutUrl: null });

    // The booker was already on Stripe's page and pays anyway.
    fake.sessions.get(open.payment.externalId!)!.status = "open";
    jobs = [];
    expect((await webhook(fake.pay(open.payment.externalId!, now))).body).toMatchObject({ received: true });
    await runRefunds();
    expect(fake.refunds).toEqual([{ payment_intent: `pi_${open.payment.externalId}`, amount: 5000, idempotencyKey: `refund:${open.payment.id}:5000` }]);
    expect(await paymentRow(open.payment.id)).toMatchObject({ status: "refunded", refundedAmount: 5000, refundNoticeSealed: null });
    // The account is gone, yet the booker still hears that the money goes back.
    expect(emails()).toEqual([refundNotice(open.email, { reason: DELETION_REASON, hostName: "Ada" })]);
  });

  it("refunds a payment that went through just before, whose webhook had not arrived", async () => {
    const open = await bookAndCheckout(MONDAY);
    fake.pay(open.payment.externalId!, now); // paid at Stripe, webhook still on its way
    jobs = [];
    const { notify: notified } = await deleteAccount(db, "host1", now, { payments: payments() });
    expect(notified).toEqual([]);
    await runRefunds();
    expect(fake.refunds.map((r) => r.amount)).toEqual([5000]);
    expect(await paymentRow(open.payment.id)).toMatchObject({ bookingId: null, status: "refunded", refundedAmount: 5000 });
    // Refunded during the deletion's own close of the checkout: the booker is emailed once.
    expect(emails()).toEqual([refundNotice(open.email, { reason: DELETION_REASON })]);
  });

  it("still deletes when Stripe can't be reached, leaving the queued close to finish the job", async () => {
    const open = await bookAndCheckout(MONDAY);
    jobs = [];
    fake.failNext(500, "Stripe is down");
    await deleteAccount(db, "host1", now, { payments: payments() });
    expect(await db.select().from(user)).toHaveLength(0);
    // The close is queued in the cancelling transaction and runs again later.
    const close = jobs.find((j) => j.key === "paymentExpire")!;
    expect(close.payload).toEqual({ paymentId: open.payment.id });
    await expirePayment(deps(), open.payment.id);
    expect(fake.sessions.get(open.payment.externalId!)!.status).toBe("expired");
    expect(await paymentRow(open.payment.id)).toMatchObject({ status: "expired" });
  });

  it("deletes with payments switched off, leaving the checkout's close queued and its payment on record", async () => {
    const open = await bookAndCheckout(MONDAY);
    jobs = [];
    await deleteAccount(db, "host1", now, { payments: { enqueue, closeCheckout: null, cipher } });
    expect(await db.select().from(user)).toHaveLength(0);
    // Queued with the cancellation and again in the final transaction (closing twice is a no-op).
    expect(jobs.filter((j) => j.key === "paymentExpire").map((j) => j.options?.id)).toEqual([expect.any(String), expect.any(String)]);
    expect(new Set(jobs.filter((j) => j.key === "paymentExpire").map((j) => j.payload.paymentId))).toEqual(new Set([open.payment.id]));
    expect(await paymentRow(open.payment.id)).toMatchObject({ bookingId: null, status: "pending" });
    expect(emails()).toEqual([]);

    // Payments come back on and the booker, still on Stripe's page, pays: refunded and told so.
    jobs = [];
    expect((await webhook(fake.pay(open.payment.externalId!, now))).body).toMatchObject({ outcome: "refunded" });
    expect(emails()).toEqual([refundNotice(open.email, { reason: DELETION_REASON })]);
    expect(jobs.map((j) => j.key).sort()).toEqual(["emailSend", "paymentRefund"]);
  });

  it("emails a booker whose payment the queued close finds after the account is gone", async () => {
    const open = await bookAndCheckout(MONDAY);
    await deleteAccount(db, "host1", now, { payments: { enqueue, closeCheckout: null, cipher } });
    fake.pay(open.payment.externalId!, now); // paid at Stripe, the webhook lost
    jobs = [];
    await expirePayment(deps(), open.payment.id);
    expect(await paymentRow(open.payment.id)).toMatchObject({ status: "refunded", refundedAmount: 5000 });
    expect(emails()).toEqual([refundNotice(open.email, { reason: DELETION_REASON })]);
  });

  it("emails a booker who cancelled before paying, whose checkout was still open when the account went", async () => {
    const open = await bookAndCheckout(MONDAY);
    // The booker cancels; the close queued for it can't run while payments are off.
    await cancelByAttendee(db, { uid: open.created.booking.uid, token: open.created.token, now });
    await deleteAccount(db, "host1", now, { payments: { enqueue, closeCheckout: null, cipher } });
    jobs = [];
    expect((await webhook(fake.pay(open.payment.externalId!, now))).body).toMatchObject({ outcome: "refunded" });
    expect(emails()).toEqual([refundNotice(open.email, { cancelledBy: "attendee" })]);
  });

  it("forgets the booker's notice once no payment can come in any more", async () => {
    const open = await bookAndCheckout(MONDAY);
    await deleteAccount(db, "host1", now, { payments: { enqueue, closeCheckout: null, cipher } });
    const maintenance = (at: number) => createMaintenanceHandler({ db, now: () => new Date(at) })();
    await maintenance(Date.now() + 2 * DAY);
    expect((await paymentRow(open.payment.id)).refundNoticeSealed).toBeTruthy();
    await maintenance(Date.now() + REFUND_NOTICE_RETENTION_MS + DAY);
    expect((await paymentRow(open.payment.id)).refundNoticeSealed).toBeNull();
  });

  it("keeps the booker's notice sealed, not in clear", async () => {
    const open = await bookAndCheckout(MONDAY);
    await deleteAccount(db, "host1", now, { payments: { enqueue, closeCheckout: null, cipher } });
    const row = await paymentRow(open.payment.id);
    expect(row.refundNoticeSealed).toBeTruthy();
    expect(row.refundNoticeSealed).not.toContain("@example.com");
    expect(row.refundNoticeSealed).not.toContain("Consultation");
  });
});

describe("Stripe's webhooks after the account is gone", () => {
  it("resolve: a repeated payment, a refund made in Stripe, an expired session", async () => {
    const made = await paidBooking(MONDAY);
    const open = await bookAndCheckout(MONDAY + DAY);
    await deleteAccount(db, "host1", now, { payments: payments() });

    const repeat = fake.webhook("checkout.session.completed", fake.sessions.get(made.payment.externalId!), now);
    expect(await webhook(repeat)).toEqual({ status: 200, body: { received: true, outcome: "duplicate" } });

    const refunded = fake.webhook("charge.refunded", { payment_intent: `pi_${made.payment.externalId}`, amount_refunded: 5000 }, now);
    expect(await webhook(refunded)).toEqual({ status: 200, body: { received: true } });
    expect(await paymentRow(made.payment.id)).toMatchObject({ status: "refunded", providerRefundedAmount: 5000 });

    const expired = fake.webhook("checkout.session.expired", fake.sessions.get(open.payment.externalId!), now);
    expect(await webhook(expired)).toEqual({ status: 200, body: { received: true } });
    expect(await paymentRow(open.payment.id)).toMatchObject({ status: "expired" });
  });
});
