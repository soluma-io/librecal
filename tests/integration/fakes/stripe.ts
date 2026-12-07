import { signStripePayload } from "@/lib/payments/stripe";

/**
 * An in-memory Stripe for the payment tests: the Checkout Session, expire and refund endpoints
 * the adapter uses, plus helpers that "pay" a session and build the signed webhook Stripe would
 * send. The E2E suite serves it over HTTP (tests/e2e/fake-stripe-server.ts).
 */

export type FakeSession = {
  id: string;
  url: string;
  status: "open" | "complete" | "expired";
  payment_status: "paid" | "unpaid";
  payment_intent: string | null;
  amount_total: number;
  currency: string;
  customer_email: string;
  /** The line item's name (the event type's title). */
  description: string;
  success_url: string;
  cancel_url: string;
  metadata: Record<string, string>;
  expires_at: number;
};

export function createFakeStripe(options: { checkoutBase?: string; webhookSecret?: string; idPrefix?: string } = {}) {
  const sessions = new Map<string, FakeSession>();
  const refunds: { payment_intent: string; amount: number; idempotencyKey: string | null }[] = [];
  const byKey = new Map<string, string>();
  let failNext: { status: number; message: string } | null = null;
  let n = 0;
  let lastForm: URLSearchParams | null = null;
  const secret = options.webhookSecret ?? "whsec_fake";
  const checkoutBase = options.checkoutBase ?? "https://checkout.stripe.test/pay";
  /** Keeps session ids unique across restarts of a long-lived fake whose database outlives it. */
  const idPrefix = options.idPrefix ?? "";

  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  async function handle(url: string, init?: RequestInit): Promise<Response> {
    if (!/^Bearer (sk|rk)_test_/.test(new Headers(init?.headers).get("authorization") ?? "")) {
      return reply(401, { error: { message: "Invalid API Key provided" } });
    }
    if (failNext) {
      const f = failNext;
      failNext = null;
      return reply(f.status, { error: { message: f.message } });
    }
    const path = new URL(url).pathname;
    const form = new URLSearchParams(typeof init?.body === "string" ? init.body : "");
    const idempotencyKey = new Headers(init?.headers).get("idempotency-key");
    if (init?.method === "POST") lastForm = form;
    if (path === "/v1/checkout/sessions" && init?.method === "POST") {
      if (idempotencyKey && byKey.has(idempotencyKey)) return reply(200, sessions.get(byKey.get(idempotencyKey)!));
      const id = `cs_test_${idPrefix}${++n}`;
      const session: FakeSession = {
        id,
        url: `${checkoutBase}/${id}`,
        status: "open",
        payment_status: "unpaid",
        payment_intent: null,
        amount_total: Number(form.get("line_items[0][price_data][unit_amount]")),
        currency: form.get("line_items[0][price_data][currency]") ?? "",
        customer_email: form.get("customer_email") ?? "",
        description: form.get("line_items[0][price_data][product_data][name]") ?? "",
        success_url: form.get("success_url") ?? "",
        cancel_url: form.get("cancel_url") ?? "",
        metadata: { bookingUid: form.get("metadata[bookingUid]") ?? "", paymentId: form.get("metadata[paymentId]") ?? "" },
        expires_at: Number(form.get("expires_at")),
      };
      sessions.set(id, session);
      if (idempotencyKey) byKey.set(idempotencyKey, id);
      return reply(200, session);
    }
    const get = /^\/v1\/checkout\/sessions\/([^/]+)$/.exec(path);
    if (get) {
      const session = sessions.get(decodeURIComponent(get[1]));
      return session ? reply(200, session) : reply(404, { error: { message: "No such checkout.session" } });
    }
    const expire = /^\/v1\/checkout\/sessions\/([^/]+)\/expire$/.exec(path);
    if (expire) {
      const session = sessions.get(decodeURIComponent(expire[1]));
      if (!session) return reply(404, { error: { message: "No such checkout.session" } });
      if (session.status !== "open") return reply(400, { error: { message: 'Only Checkout Sessions with a status in ["open"] can be expired.' } });
      session.status = "expired";
      return reply(200, session);
    }
    if (path === "/v1/refunds" && init?.method === "POST") {
      if (idempotencyKey && refunds.some((r) => r.idempotencyKey === idempotencyKey)) return reply(200, { id: "re_dup", status: "succeeded" });
      refunds.push({ payment_intent: form.get("payment_intent") ?? "", amount: Number(form.get("amount")), idempotencyKey });
      return reply(200, { id: `re_${refunds.length}`, status: "succeeded" });
    }
    return reply(404, { error: { message: `Unrecognized request URL (${path})` } });
  }

  /** Builds the signed webhook request body and headers for an event about a session. */
  function webhook(type: string, object: unknown, now = Date.now()) {
    const body = JSON.stringify({ id: `evt_${++n}`, object: "event", type, data: { object } });
    return { body, headers: new Headers({ "stripe-signature": signStripePayload(body, secret, now), "content-type": "application/json" }) };
  }

  return {
    secret,
    sessions,
    refunds,
    fetch: (url: string, init?: RequestInit) => handle(url, init),
    /** The form of the last POST, to check what was sent. */
    get lastForm() {
      return lastForm;
    },
    /** The next API call answers with this error. */
    failNext(status: number, message = "Something went wrong") {
      failNext = { status, message };
    },
    /** The booker completes the checkout; returns the `checkout.session.completed` webhook. */
    pay(sessionId: string, now = Date.now()) {
      const session = sessions.get(sessionId);
      if (!session) throw new Error(`no session ${sessionId}`);
      session.status = "complete";
      session.payment_status = "paid";
      session.payment_intent = `pi_${sessionId}`;
      return webhook("checkout.session.completed", session, now);
    },
    /** Stripe expired the session; returns the `checkout.session.expired` webhook. */
    expire(sessionId: string, now = Date.now()) {
      const session = sessions.get(sessionId)!;
      session.status = "expired";
      return webhook("checkout.session.expired", session, now);
    },
    webhook,
  };
}

export type FakeStripe = ReturnType<typeof createFakeStripe>;
