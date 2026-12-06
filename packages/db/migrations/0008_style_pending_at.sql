ALTER TABLE "product_images" ADD COLUMN "style_pending_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "uploads" ADD COLUMN "style_pending_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "product_images_style_pending_idx" ON "product_images" USING btree ("style_status","style_pending_at");--> statement-breakpoint
CREATE INDEX "uploads_style_pending_idx" ON "uploads" USING btree ("style_status","style_pending_at");