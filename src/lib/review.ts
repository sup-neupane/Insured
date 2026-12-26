import type { DocumentKind, Stage } from "./domain";
import type { StampCorner } from "./pdf/stamp";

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
  /** What the office does before approving. */
  task: string;
  /** Set for offices that may stamp `input` on screen: where the stamp appears first. */
  stamp?: { corner: StampCorner };
  /** Whether the office also checks the student's ID card. */
  showsIdCard?: boolean;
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
    task: "Approve to place the stamp on the letter here. You can also stamp a printed copy and upload the scan.",
    stamp: { corner: "top-left" },
    approveLabel: "Approve and send to Academic Wing",
    approvedMessage: "Campus Admin stamped your letter. It is now with Academic Wing.",
  },
  ACADEMIC_WING: {
    title: "Academic Wing",
    emptyText: "Applications show up here after Campus Admin stamps the letter.",
    input: "STAMPED_FSU_LETTER",
    output: "CAMPUS_LETTER",
    task: "Check the stamped letter and the ID card, prepare the official campus letter, then upload it.",
    showsIdCard: true,
    approveLabel: "Approve and send letter and ID card to Campus Chief",
    approvedMessage: "Academic Wing prepared your campus letter. It is now with Campus Chief, with your ID card.",
  },
  CAMPUS_CHIEF: {
    title: "Campus Chief",
    emptyText: "Campus letters show up here after Academic Wing prepares them.",
    input: "CAMPUS_LETTER",
    output: "SIGNED_CAMPUS_LETTER",
    task: "Approve to place the stamp on the campus letter here. You can also sign a printed copy and upload the scan.",
    stamp: { corner: "bottom-right" },
    showsIdCard: true,
    approveLabel: "Approve and send letter and ID card to TU",
    approvedMessage: "Campus Chief approved your campus letter. It is now with TU, with your ID card.",
  },
  TU: {
    title: "TU Admin",
    emptyText: "Signed campus letters and ID cards show up here after Campus Chief approves them.",
    input: "SIGNED_CAMPUS_LETTER",
    output: "TU_LETTER",
    task: "Check the signed campus letter and the ID card, prepare the TU letter, then upload it.",
    showsIdCard: true,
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
