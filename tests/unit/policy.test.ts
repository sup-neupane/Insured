import { describe, expect, test } from "bun:test";
import { ROLES, STAGES, type Role, type Stage, type Status, type DocumentKind } from "@/lib/domain";
import {
  canDecide,
  canReadDocument,
  canReadEvent,
  canOpenPage,
  canSubmit,
  canViewApplication,
  DASHBOARDS,
  PAGE_ROLES,
  pageAfterLogin,
  type Actor,
  type ProtectedPage,
} from "@/server/authorization/policy";

const PAGES: Record<ProtectedPage, Role[]> = {
  "/student": ["STUDENT"],
  "/admin": ["COLLEGE_ADMIN", "ACADEMIC_WING", "CAMPUS_CHIEF", "TU_ADMIN"],
  "/admin/campus": ["COLLEGE_ADMIN"],
  "/admin/academic-wing": ["ACADEMIC_WING"],
  "/admin/campus-chief": ["CAMPUS_CHIEF"],
  "/admin/tu": ["TU_ADMIN"],
  "/hospital": ["HOSPITAL"],
  "/notifications": [...ROLES],
};

describe("pages", () => {
  test("the expectations cover every protected page", () => {
    expect(Object.keys(PAGE_ROLES).sort()).toEqual(Object.keys(PAGES).sort());
  });
  for (const page of Object.keys(PAGES) as ProtectedPage[]) {
    for (const role of ROLES) {
      const allowed = PAGES[page].includes(role);
      test(`${role} ${allowed ? "may" : "may not"} open ${page}`, () => {
        expect(canOpenPage(role, page)).toBe(allowed);
      });
    }
  }
  test("every role may open its own dashboard", () => {
    for (const role of ROLES) expect(canOpenPage(role, DASHBOARDS[role] as ProtectedPage)).toBe(true);
  });
});

describe("page after login", () => {
  test("honours an allowed page and nothing else", () => {
    expect(pageAfterLogin("TU_ADMIN", "/admin")).toBe("/admin");
    expect(pageAfterLogin("STUDENT", "/notifications")).toBe("/notifications");
    for (const bad of ["/admin", "https://evil.test", "//evil.test", "/\\evil.test", "constructor", "", null]) {
      expect(pageAfterLogin("STUDENT", bad)).toBe("/student");
    }
  });
});

const PULCHOWK = "Pulchowk Campus";
const actor = (role: Role, over: Partial<Actor> = {}): Actor => ({
  id: `${role}-id`,
  role,
  campus: role === "TU_ADMIN" || role === "HOSPITAL" ? null : PULCHOWK,
  hospitalId: role === "HOSPITAL" ? "hospital-a" : null,
  ...over,
});

/** What the server attaches when it forwards an application or the student submits. */
const ATTACHED: Partial<Record<Stage, string[]>> = {
  CAMPUS_CHIEF: ["STUDENT_ID-1"], TU: ["SIGNED_CAMPUS_LETTER-1", "STUDENT_ID-1"], HOSPITAL: ["TU_LETTER-1"],
};

const application = (currentStage: Stage, currentStatus: Status = "SUBMITTED") => ({
  studentId: "STUDENT-id",
  campus: PULCHOWK,
  currentStage,
  submissions: STAGES.slice(0, STAGES.indexOf(currentStage) + 1).map((stage) => ({
    id: `${stage}-1`,
    stage,
    status: stage === currentStage ? currentStatus : ("APPROVED" as const),
    hospitalId: stage === "HOSPITAL" ? "hospital-a" : null,
    attachments: ATTACHED[stage] ?? [],
  })),
});

/** The stage whose submission holds each file. */
const PRODUCED_AT: Record<DocumentKind, Stage> = {
  FSU_LETTER: "COLLEGE_ADMIN",
  STUDENT_ID: "COLLEGE_ADMIN",
  STAMPED_FSU_LETTER: "COLLEGE_ADMIN",
  CAMPUS_LETTER: "ACADEMIC_WING",
  SIGNED_CAMPUS_LETTER: "CAMPUS_CHIEF",
  TU_LETTER: "TU",
  DOCTOR_SLIP: "HOSPITAL",
  APPROVAL_SLIP: "HOSPITAL",
};
const file = (kind: DocumentKind, attempt = 1) => ({
  id: `${kind}-${attempt}`, kind, submissionId: `${PRODUCED_AT[kind]}-${attempt}`,
});

const OFFICE: Record<Stage, Role> = {
  COLLEGE_ADMIN: "COLLEGE_ADMIN",
  ACADEMIC_WING: "ACADEMIC_WING",
  CAMPUS_CHIEF: "CAMPUS_CHIEF",
  TU: "TU_ADMIN",
  HOSPITAL: "HOSPITAL",
};

describe("applications", () => {
  for (const [position, stage] of STAGES.entries()) {
    const reached = STAGES.slice(0, position + 1).map((s) => OFFICE[s]);
    for (const role of ROLES) {
      const sees = role === "STUDENT" || reached.includes(role);
      test(`at ${stage}: ${role} ${sees ? "sees" : "does not see"} it`, () => {
        expect(canViewApplication(actor(role), application(stage))).toBe(sees);
      });
      const decides = role === OFFICE[stage];
      test(`at ${stage}: ${role} ${decides ? "may" : "may not"} decide`, () => {
        expect(canDecide(actor(role), application(stage))).toBe(decides);
      });
    }
  }

  test("only the owner sees and submits as a student", () => {
    const other = actor("STUDENT", { id: "someone-else" });
    expect(canViewApplication(other, application("TU"))).toBe(false);
    expect(canSubmit(other, application("TU"))).toBe(false);
    expect(canSubmit(actor("STUDENT"), application("TU"))).toBe(true);
    for (const role of ROLES.filter((r) => r !== "STUDENT")) {
      expect(canSubmit(actor(role, { id: "STUDENT-id" }), application("TU"))).toBe(false);
    }
  });

  test("another campus sees nothing", () => {
    for (const role of ["COLLEGE_ADMIN", "ACADEMIC_WING", "CAMPUS_CHIEF"] as const) {
      const outsider = actor(role, { campus: "Another Campus" });
      expect(canViewApplication(outsider, application("HOSPITAL"))).toBe(false);
      expect(canDecide(outsider, application(role))).toBe(false);
    }
  });

  test("another hospital sees nothing", () => {
    const outsider = actor("HOSPITAL", { hospitalId: "hospital-b" });
    expect(canViewApplication(outsider, application("HOSPITAL"))).toBe(false);
    expect(canDecide(outsider, application("HOSPITAL"))).toBe(false);
  });

  test("a hospital that handled an earlier attempt can look but not decide", () => {
    const moved = application("HOSPITAL");
    moved.submissions.push({
      id: "HOSPITAL-2", stage: "HOSPITAL", status: "SUBMITTED", hospitalId: "hospital-b", attachments: ["TU_LETTER-1"],
    });
    expect(canViewApplication(actor("HOSPITAL"), moved)).toBe(true);
    expect(canDecide(actor("HOSPITAL"), moved)).toBe(false);
    expect(canDecide(actor("HOSPITAL", { hospitalId: "hospital-b" }), moved)).toBe(true);
  });

  test("an unsent draft is invisible to the office", () => {
    expect(canViewApplication(actor("TU_ADMIN"), application("TU", "DRAFT"))).toBe(false);
    expect(canViewApplication(actor("HOSPITAL"), application("HOSPITAL", "DRAFT"))).toBe(false);
  });
});

describe("documents and history", () => {
  test("each role reads only the files it works with, and never before its stage", () => {
    const readers = (kind: DocumentKind, stage: Stage) =>
      ROLES.filter((role) => canReadDocument(actor(role), application(stage), file(kind)));
    expect(readers("FSU_LETTER", "HOSPITAL")).toEqual(["STUDENT", "COLLEGE_ADMIN"]);
    expect(readers("STUDENT_ID", "HOSPITAL"))
      .toEqual(["STUDENT", "COLLEGE_ADMIN", "ACADEMIC_WING", "CAMPUS_CHIEF", "TU_ADMIN"]);
    expect(readers("STUDENT_ID", "COLLEGE_ADMIN")).toEqual(["STUDENT", "COLLEGE_ADMIN"]);
    expect(readers("STUDENT_ID", "ACADEMIC_WING")).toEqual(["STUDENT", "COLLEGE_ADMIN", "ACADEMIC_WING"]);
    expect(readers("STAMPED_FSU_LETTER", "HOSPITAL")).toEqual(["STUDENT", "COLLEGE_ADMIN", "ACADEMIC_WING"]);
    expect(readers("CAMPUS_LETTER", "HOSPITAL")).toEqual(["ACADEMIC_WING", "CAMPUS_CHIEF"]);
    expect(readers("SIGNED_CAMPUS_LETTER", "HOSPITAL")).toEqual(["STUDENT", "CAMPUS_CHIEF", "TU_ADMIN"]);
    expect(readers("TU_LETTER", "HOSPITAL")).toEqual(["STUDENT", "TU_ADMIN", "HOSPITAL"]);
    expect(readers("DOCTOR_SLIP", "HOSPITAL")).toEqual(["STUDENT", "HOSPITAL"]);
    expect(readers("APPROVAL_SLIP", "HOSPITAL")).toEqual(["STUDENT", "HOSPITAL"]);
    expect(readers("STAMPED_FSU_LETTER", "COLLEGE_ADMIN")).toEqual(["STUDENT", "COLLEGE_ADMIN"]);
    expect(readers("CAMPUS_LETTER", "ACADEMIC_WING")).toEqual(["ACADEMIC_WING"]);
  });

  test("offices read history up to their stage, and returns that reach them", () => {
    const wing = actor("ACADEMIC_WING");
    const app = application("HOSPITAL");
    expect(canReadEvent(wing, app, { submissionId: "COLLEGE_ADMIN-1", stage: "COLLEGE_ADMIN", returnedTo: null })).toBe(true);
    expect(canReadEvent(wing, app, { submissionId: "CAMPUS_CHIEF-1", stage: "CAMPUS_CHIEF", returnedTo: null })).toBe(false);
    expect(canReadEvent(wing, app, { submissionId: "CAMPUS_CHIEF-1", stage: "CAMPUS_CHIEF", returnedTo: "ACADEMIC_WING" })).toBe(true);
    expect(canReadEvent(wing, app, { submissionId: "HOSPITAL-1", stage: "HOSPITAL", returnedTo: "HOSPITAL" })).toBe(false);
    expect(canReadEvent(actor("COLLEGE_ADMIN"), app, { submissionId: "CAMPUS_CHIEF-1", stage: "CAMPUS_CHIEF", returnedTo: "ACADEMIC_WING" })).toBe(false);
    expect(canReadEvent(actor("STUDENT"), app, { submissionId: "HOSPITAL-1", stage: "HOSPITAL", returnedTo: null })).toBe(true);
  });

  test("TU reads only the signed letter and the ID card that were sent to it", () => {
    const resigned = application("TU", "REVISION_REQUIRED");
    expect(canReadDocument(actor("TU_ADMIN"), resigned, file("STUDENT_ID", 1))).toBe(true);
    expect(canReadDocument(actor("TU_ADMIN"), resigned, file("STUDENT_ID", 2))).toBe(false);
    expect(canReadDocument(actor("TU_ADMIN"), application("TU", "DRAFT"), file("STUDENT_ID", 1))).toBe(false);
    expect(canReadDocument(actor("TU_ADMIN"), resigned, file("SIGNED_CAMPUS_LETTER", 1))).toBe(true);
    expect(canReadDocument(actor("TU_ADMIN"), resigned, file("SIGNED_CAMPUS_LETTER", 2))).toBe(false);
  });

  test("a hospital reads only the files and history of requests sent to it", () => {
    const moved = application("HOSPITAL", "REJECTED");
    moved.submissions.push({
      id: "HOSPITAL-2", stage: "HOSPITAL", status: "SUBMITTED", hospitalId: "hospital-b",
      attachments: ["TU_LETTER-1", "DOCTOR_SLIP-9"],
    });
    const [first, second] = [actor("HOSPITAL"), actor("HOSPITAL", { hospitalId: "hospital-b" })];
    const event = (stage: Stage, submissionId: string) => ({ submissionId, stage, returnedTo: null });
    for (const kind of ["DOCTOR_SLIP", "APPROVAL_SLIP"] as const) {
      expect(canReadDocument(first, moved, file(kind, 1))).toBe(true);
      expect(canReadDocument(first, moved, file(kind, 2))).toBe(false);
      expect(canReadDocument(second, moved, file(kind, 1))).toBe(false);
      expect(canReadDocument(second, moved, file(kind, 2))).toBe(true);
    }
    expect(canReadDocument(second, moved, file("TU_LETTER"))).toBe(true);
    // Sent along again from an earlier request.
    expect(canReadDocument(second, moved, { ...file("DOCTOR_SLIP"), id: "DOCTOR_SLIP-9" })).toBe(true);
    expect(canReadEvent(first, moved, event("HOSPITAL", "HOSPITAL-1"))).toBe(true);
    expect(canReadEvent(first, moved, event("HOSPITAL", "HOSPITAL-2"))).toBe(false);
    expect(canReadEvent(second, moved, event("HOSPITAL", "HOSPITAL-1"))).toBe(false);
    expect(canReadEvent(second, moved, event("CAMPUS_CHIEF", "CAMPUS_CHIEF-1"))).toBe(false);
  });
});
