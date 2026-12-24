CREATE TABLE "requested_tests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"submission_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"name" text NOT NULL,
	"slip_document_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "requested_tests_position_unique" UNIQUE("submission_id","position"),
	CONSTRAINT "requested_tests_name_length" CHECK (char_length("requested_tests"."name") between 1 and 200)
);
--> statement-breakpoint
ALTER TABLE "stage_submissions" ADD COLUMN "attached_document_id" uuid;--> statement-breakpoint
ALTER TABLE "requested_tests" ADD CONSTRAINT "requested_tests_submission_id_stage_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."stage_submissions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requested_tests" ADD CONSTRAINT "requested_tests_slip_document_id_documents_id_fk" FOREIGN KEY ("slip_document_id") REFERENCES "public"."documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stage_submissions" ADD CONSTRAINT "stage_submissions_attached_document_id_documents_id_fk" FOREIGN KEY ("attached_document_id") REFERENCES "public"."documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stage_submissions" ADD CONSTRAINT "stage_submissions_hospital_chosen" CHECK ("stage_submissions"."stage" <> 'HOSPITAL' or "stage_submissions"."status" = 'DRAFT' or "stage_submissions"."hospital_id" is not null);