import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigserial,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { LetterFields } from "../../lib/letter";
import { APPLICATION_STATUSES, DOCUMENT_KINDS, ROLES, STAGES, STATUSES } from "../../lib/domain";

export const roleEnum = pgEnum("role", ROLES);
export const stageEnum = pgEnum("stage", STAGES);
export const statusEnum = pgEnum("submission_status", STATUSES);
export const applicationStatusEnum = pgEnum("application_status", APPLICATION_STATUSES);
export const documentKindEnum = pgEnum("document_kind", DOCUMENT_KINDS);
export const insuranceCategoryEnum = pgEnum("insurance_category", ["COVERED", "NOT_COVERED", "DISCOUNT"]);
export const eventTypeEnum = pgEnum("event_type", [
  "CREATED",
  "UPLOADED",
  "SUBMITTED",
  "APPROVED",
  "REJECTED",
  "RETURNED",
  "DOWNLOADED",
]);

const time = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => time("created_at").notNull().defaultNow();

export const hospitals = pgTable("hospitals", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().unique(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
});

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    role: roleEnum("role").notNull(),
    /** Stored in upper case. Students only. */
    rollNumber: text("roll_number").unique(),
    /** Stored in lower case. Staff only. */
    username: text("username").unique(),
    fullName: text("full_name").notNull(),
    campus: text("campus"),
    hospitalId: uuid("hospital_id").references(() => hospitals.id),
    passwordHash: text("password_hash").notNull(),
    mustChangePassword: boolean("must_change_password").notNull().default(true),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: time("updated_at")
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    check(
      "users_login_matches_role",
      sql`case when ${t.role} = 'STUDENT'
        then ${t.rollNumber} is not null and ${t.username} is null
        else ${t.username} is not null and ${t.rollNumber} is null end`,
    ),
    check(
      "users_campus_matches_role",
      sql`${t.role} in ('TU_ADMIN', 'HOSPITAL') or ${t.campus} is not null`,
    ),
    check("users_hospital_matches_role", sql`(${t.role} = 'HOSPITAL') = (${t.hospitalId} is not null)`),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: time("expires_at").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("sessions_user_idx").on(t.userId), index("sessions_expires_idx").on(t.expiresAt)],
);

export const loginAttempts = pgTable("login_attempts", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  windowStart: time("window_start").notNull(),
});

export const applications = pgTable(
  "applications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studentId: uuid("student_id")
      .notNull()
      .references(() => users.id),
    campus: text("campus").notNull(),
    status: applicationStatusEnum("status").notNull().default("ACTIVE"),
    currentStage: stageEnum("current_stage").notNull().default("COLLEGE_ADMIN"),
    createdAt: createdAt(),
    updatedAt: time("updated_at")
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    completedAt: time("completed_at"),
  },
  (t) => [
    uniqueIndex("applications_one_active_per_student")
      .on(t.studentId)
      .where(sql`${t.status} = 'ACTIVE'`),
    index("applications_student_idx").on(t.studentId),
    index("applications_campus_idx").on(t.campus),
  ],
);

export const stageSubmissions = pgTable(
  "stage_submissions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    applicationId: uuid("application_id")
      .notNull()
      .references(() => applications.id),
    stage: stageEnum("stage").notNull(),
    attempt: integer("attempt").notNull(),
    status: statusEnum("status").notNull(),
    /** The hospital the request was sent to. HOSPITAL stage only. */
    hospitalId: uuid("hospital_id").references(() => hospitals.id),
    /** The approved original the server attached. TU and HOSPITAL stages only. */
    attachedDocumentId: uuid("attached_document_id").references((): AnyPgColumn => documents.id),
    /** The student's ID card the server attached. CAMPUS_CHIEF and TU stages only. */
    idCardDocumentId: uuid("id_card_document_id").references((): AnyPgColumn => documents.id),
    submittedAt: time("submitted_at"),
    decidedAt: time("decided_at"),
    decidedBy: uuid("decided_by").references(() => users.id),
    /** Set when a return to an earlier stage cancels this attempt. */
    invalidatedAt: time("invalidated_at"),
    createdAt: createdAt(),
  },
  (t) => [
    unique("stage_submissions_attempt_unique").on(t.applicationId, t.stage, t.attempt),
    index("stage_submissions_queue_idx").on(t.stage, t.status),
    index("stage_submissions_hospital_idx").on(t.hospitalId, t.status),
    check("stage_submissions_attempt_positive", sql`${t.attempt} > 0`),
    check("stage_submissions_locked_is_derived", sql`${t.status} <> 'LOCKED'`),
    check(
      "stage_submissions_hospital_stage",
      sql`${t.hospitalId} is null or ${t.stage} = 'HOSPITAL'`,
    ),
    check(
      "stage_submissions_hospital_chosen",
      sql`${t.stage} <> 'HOSPITAL' or ${t.status} = 'DRAFT' or ${t.hospitalId} is not null`,
    ),
  ],
);

export const documents = pgTable(
  "documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    applicationId: uuid("application_id")
      .notNull()
      .references(() => applications.id),
    submissionId: uuid("submission_id").references(() => stageSubmissions.id),
    kind: documentKindEnum("kind").notNull(),
    storageKey: text("storage_key").notNull().unique(),
    originalName: text("original_name").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    sha256: text("sha256").notNull(),
    uploadedBy: uuid("uploaded_by")
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    index("documents_application_idx").on(t.applicationId),
    index("documents_submission_idx").on(t.submissionId),
  ],
);

/** The medical tests of one request to a hospital. Medical data: only the student and that hospital read it. */
export const requestedTests = pgTable(
  "requested_tests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    submissionId: uuid("submission_id")
      .notNull()
      .references(() => stageSubmissions.id),
    position: integer("position").notNull(),
    name: text("name").notNull(),
    /** The doctor's slip for this test. May come from an earlier request of the application. */
    slipDocumentId: uuid("slip_document_id").references(() => documents.id),
    createdAt: createdAt(),
  },
  (t) => [
    unique("requested_tests_position_unique").on(t.submissionId, t.position),
    check("requested_tests_name_length", sql`char_length(${t.name}) between 1 and 200`),
  ],
);

/** Append-only: a trigger in the migrations rejects updates and deletes. */
export const applicationEvents = pgTable(
  "application_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    applicationId: uuid("application_id")
      .notNull()
      .references(() => applications.id),
    submissionId: uuid("submission_id").references(() => stageSubmissions.id),
    documentId: uuid("document_id").references(() => documents.id),
    actorId: uuid("actor_id")
      .notNull()
      .references(() => users.id),
    actorRole: roleEnum("actor_role").notNull(),
    type: eventTypeEnum("type").notNull(),
    stage: stageEnum("stage").notNull(),
    fromStatus: statusEnum("from_status"),
    toStatus: statusEnum("to_status"),
    comment: text("comment"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: createdAt(),
  },
  (t) => [index("application_events_application_idx").on(t.applicationId, t.id)],
);

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    applicationId: uuid("application_id").references(() => applications.id),
    message: text("message").notNull(),
    readAt: time("read_at"),
    createdAt: createdAt(),
  },
  (t) => [
    index("notifications_user_idx").on(t.userId, t.createdAt),
    index("notifications_unread_idx").on(t.userId).where(sql`${t.readAt} is null`),
  ],
);


export const letterDrafts = pgTable("letter_drafts", {
  studentId: uuid("student_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  /** What the student filled in. Null in drafts from the old drag-and-drop editor. */
  fields: jsonb("fields").$type<LetterFields>(),
  /** Text boxes of the old editor. No longer read; kept so that no saved work is destroyed. */
  boxes: jsonb("boxes").$type<unknown[]>().notNull().default([]),
  revision: integer("revision").notNull(),
  updatedAt: time("updated_at").notNull().defaultNow(),
});

/** Uploads not yet submitted. Submitting moves them into `documents`. */
export const draftUploads = pgTable(
  "draft_uploads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studentId: uuid("student_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    kind: documentKindEnum("kind").notNull(),
    storageKey: text("storage_key").notNull().unique(),
    originalName: text("original_name").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    sha256: text("sha256").notNull(),
    createdAt: createdAt(),
  },
  (t) => [unique("draft_uploads_one_per_kind").on(t.studentId, t.kind)],
);

/** Official insurance information, loaded by `bun run insurance:seed`. */
export const insuranceItems = pgTable("insurance_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  category: insuranceCategoryEnum("category").notNull(),
  position: integer("position").notNull(),
  title: text("title").notNull(),
  details: text("details"),
});

/** The public directory. Separate from `hospitals`, which are the ones that have accounts. */
export const insuranceHospitals = pgTable("insurance_hospitals", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().unique(),
  address: text("address").notNull(),
  phones: text("phones").array().notNull(),
  email: text("email"),
});
