-- 0.20.0: the booker's refund notice, sealed, kept on a payment whose booking is deleted while its
-- checkout is open, so a payment that still comes in is refunded and the booker told. Nullable; no row changes.
ALTER TABLE "payment" ADD COLUMN "refund_notice_sealed" text;
