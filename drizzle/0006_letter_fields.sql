ALTER TABLE "letter_drafts" ALTER COLUMN "boxes" SET DEFAULT '[]'::jsonb;--> statement-breakpoint
ALTER TABLE "letter_drafts" ADD COLUMN "fields" jsonb;