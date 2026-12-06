CREATE TYPE "public"."ai_job_kind" AS ENUM('SUGGEST', 'TRANSLATE');--> statement-breakpoint
CREATE TYPE "public"."ai_job_status" AS ENUM('QUEUED', 'RUNNING', 'DONE', 'FAILED');--> statement-breakpoint
CREATE TYPE "public"."style_status" AS ENUM('NONE', 'PENDING', 'READY', 'FAILED', 'COLOR_CHANGED');--> statement-breakpoint
CREATE TABLE "ai_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "ai_job_kind" NOT NULL,
	"status" "ai_job_status" DEFAULT 'QUEUED' NOT NULL,
	"subject" jsonb NOT NULL,
	"result" jsonb,
	"error" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "product_images" ADD COLUMN "styled_key" text;--> statement-breakpoint
ALTER TABLE "product_images" ADD COLUMN "style_status" "style_status" DEFAULT 'NONE' NOT NULL;--> statement-breakpoint
ALTER TABLE "product_images" ADD COLUMN "color_delta" real;--> statement-breakpoint
ALTER TABLE "product_images" ADD COLUMN "upload_id" uuid;--> statement-breakpoint
ALTER TABLE "uploads" ADD COLUMN "styled_key" text;--> statement-breakpoint
ALTER TABLE "uploads" ADD COLUMN "style_status" "style_status" DEFAULT 'NONE' NOT NULL;--> statement-breakpoint
ALTER TABLE "uploads" ADD COLUMN "color_delta" real;--> statement-breakpoint
CREATE INDEX "product_images_upload_idx" ON "product_images" USING btree ("upload_id");