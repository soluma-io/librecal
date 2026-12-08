-- 0.21.0: payments a booker has been told about, and payments charged at another amount than the price.
-- New nullable columns; one partial index; one check.
ALTER TABLE "payment" ADD COLUMN "refund_told_amount" integer;--> statement-breakpoint
ALTER TABLE "payment" ADD COLUMN "expected_amount" integer;--> statement-breakpoint
ALTER TABLE "payment" ADD COLUMN "expected_currency" text;--> statement-breakpoint
ALTER TABLE "payment" ADD COLUMN "reviewed_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "payment_review_idx" ON "payment" USING btree ("created_at") WHERE "payment"."expected_amount" is not null and "payment"."reviewed_at" is null;--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_refund_told_range" CHECK ("payment"."refund_told_amount" >= 0 AND "payment"."refund_told_amount" <= "payment"."amount");--> statement-breakpoint
-- Before 0.21.0 the booker of a cancelled or declined paid booking was told by its booking job, a
-- deletion or a late payment's notice, with nothing recorded. Those told more than a day ago (their
-- jobs are long done) are recorded as told what was decided, so a later deletion does not email them
-- again. Newer ones and ones still holding a notice are left to the paths that tell them.
UPDATE "payment" AS p SET "refund_told_amount" = p."refunded_amount"
FROM "booking" AS b
WHERE b."id" = p."booking_id"
  AND p."status" IN ('paid', 'partially_refunded', 'refunded')
  AND p."refund_notice_sealed" IS NULL
  AND b."status" IN ('cancelled', 'rejected')
  AND coalesce(b."cancelled_at", b."decided_at", p."refunded_at", p."paid_at") < now() - interval '1 day';
