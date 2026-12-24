import { describe, expect, test } from "bun:test";
import { ROLES, STAGES, type Role, type Stage, type Status } from "@/lib/domain";
import {
  canDecide,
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

const application = (currentStage: Stage, currentStatus: Status = "SUBMITTED") => ({
  studentId: "STUDENT-id",
  campus: PULCHOWK,
  currentStage,
  submissions: STAGES.slice(0, STAGES.indexOf(currentStage) + 1).map((stage) => ({
    stage,
    status: stage === currentStage ? currentStatus : ("APPROVED" as const),
    hospitalId: stage === "HOSPITAL" ? "hospital-a" : null,
  })),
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
    moved.submissions.push({ stage: "HOSPITAL", status: "SUBMITTED", hospitalId: "hospital-b" });
    expect(canViewApplication(actor("HOSPITAL"), moved)).toBe(true);
    expect(canDecide(actor("HOSPITAL"), moved)).toBe(false);
    expect(canDecide(actor("HOSPITAL", { hospitalId: "hospital-b" }), moved)).toBe(true);
  });

  test("an unsent draft is invisible to the office", () => {
    expect(canViewApplication(actor("TU_ADMIN"), application("TU", "DRAFT"))).toBe(false);
    expect(canViewApplication(actor("HOSPITAL"), application("HOSPITAL", "DRAFT"))).toBe(false);
  });
});
