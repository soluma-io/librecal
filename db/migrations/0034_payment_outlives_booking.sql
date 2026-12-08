-- 0.18.0: a payment outlives its booking (PAY-003/004). Relaxes NOT NULL and turns the cascade into
-- SET NULL, so deleting a host or an event type keeps the record of money that moved. No row changes.
ALTER TABLE "payment" DROP CONSTRAINT "payment_booking_id_booking_id_fk";
--> statement-breakpoint
ALTER TABLE "payment" ALTER COLUMN "booking_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_booking_id_booking_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."booking"("id") ON DELETE set null ON UPDATE no action;