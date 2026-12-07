ALTER TABLE "product_images" ALTER COLUMN "style_pending_at" SET DATA TYPE timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "product_images" ALTER COLUMN "style_started_at" SET DATA TYPE timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "uploads" ALTER COLUMN "style_pending_at" SET DATA TYPE timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "uploads" ALTER COLUMN "style_started_at" SET DATA TYPE timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "ai_queue_state" ADD CONSTRAINT "ai_queue_state_single_row" CHECK ("ai_queue_state"."id" = 1);