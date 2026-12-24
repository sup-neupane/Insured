import type { DocumentKind, Stage } from "./domain";

export const QUEUE_FILTERS = ["pending", "approved", "rejected", "revision"] as const;
export type QueueFilter = (typeof QUEUE_FILTERS)[number];

export const FILTER_LABELS: Record<QueueFilter, string> = {
  pending: "Pending",
  approved: "Approved",
  rejected: "Rejected",
  revision: "Revision required",
};

export const MAX_COMMENT = 1000;

export type ReviewConfig = {
  title: string;
  /** Shown when nothing is waiting. */
  emptyText: string;
  /** Shown above the queue. */
  queueNote?: string;
  /** The file the office works from. */
  input: DocumentKind;
  /** The scanned file an approval must carry. */
  output: DocumentKind;
  /** What the office does on paper before uploading. */
  task: string;
  approveLabel: string;
  /** Sent to the student after an approval. */
  approvedMessage: string;
};

/** Everything that differs between the offices. The review pages and service are shared. */
export const REVIEWS: Record<Stage, ReviewConfig> = {
  COLLEGE_ADMIN: {
    title: "Campus Admin",
    emptyText: "Letters from students show up here, ready to stamp.",
    input: "FSU_LETTER",
    output: "STAMPED_FSU_LETTER",
    task: "Download and print the letter, stamp it, then upload the scan.",
    approveLabel: "Approve and send to Academic Wing",
    approvedMessage: "Campus Admin stamped your letter. It is now with Academic Wing.",
  },
  ACADEMIC_WING: {
    title: "Academic Wing",
    emptyText: "Applications show up here after Campus Admin stamps the letter.",
    input: "STAMPED_FSU_LETTER",
    output: "CAMPUS_LETTER",
    task: "Download the stamped letter, prepare the official campus letter, then upload it.",
    approveLabel: "Approve and send to Campus Chief",
    approvedMessage: "Academic Wing prepared your campus letter. It is now with Campus Chief.",
  },
  CAMPUS_CHIEF: {
    title: "Campus Chief",
    emptyText: "Campus letters show up here after Academic Wing prepares them.",
    input: "CAMPUS_LETTER",
    output: "SIGNED_CAMPUS_LETTER",
    task: "Download and print the campus letter, sign it, then upload the scan.",
    approveLabel: "Approve and send to student",
    approvedMessage: "Campus Chief signed your campus letter. It is ready to download.",
  },
  TU: {
    title: "TU Admin",
    emptyText: "Signed campus letters show up here after students submit them.",
    input: "SIGNED_CAMPUS_LETTER",
    output: "TU_LETTER",
    task: "Download the signed campus letter, prepare the TU letter, then upload it.",
    approveLabel: "Approve and send to student",
    approvedMessage: "TU approved your application. The TU letter is ready to download.",
  },
  HOSPITAL: {
    title: "Hospital portal",
    emptyText: "Students show up here after they send their TU letter and medical tests.",
    queueNote: "Cleared by campus and TU",
    input: "TU_LETTER",
    output: "APPROVAL_SLIP",
    task: "Review the tests and the TU letter, stamp the approval slip, then upload the scan. Approval covers the whole request.",
    approveLabel: "Approve and send to student",
    approvedMessage: "The hospital approved your request. The approval slip is ready to download.",
  },
};

/** Whether an office produced the file, as opposed to the student. */
export const isOfficeFile = (kind: DocumentKind) =>
  Object.values(REVIEWS).some(({ output }) => output === kind);
