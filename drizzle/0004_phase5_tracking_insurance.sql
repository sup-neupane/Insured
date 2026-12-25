CREATE TYPE "public"."insurance_category" AS ENUM('COVERED', 'NOT_COVERED', 'DISCOUNT');--> statement-breakpoint
CREATE TABLE "insurance_hospitals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"address" text NOT NULL,
	"phones" text[] NOT NULL,
	"email" text,
	CONSTRAINT "insurance_hospitals_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "insurance_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"category" "insurance_category" NOT NULL,
	"position" integer NOT NULL,
	"title" text NOT NULL,
	"details" text
);
--> statement-breakpoint
CREATE INDEX "applications_campus_idx" ON "applications" USING btree ("campus");--> statement-breakpoint
CREATE INDEX "notifications_unread_idx" ON "notifications" USING btree ("user_id") WHERE "notifications"."read_at" is null;--> statement-breakpoint
CREATE INDEX "stage_submissions_hospital_idx" ON "stage_submissions" USING btree ("hospital_id","status");