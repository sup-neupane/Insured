import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { and, desc, eq } from "drizzle-orm";
import { PDFDocument } from "pdf-lib";
import { DOCUMENT_KINDS, ROLES, type DocumentKind, type Role } from "@/lib/domain";
import { createSession, SESSION_COOKIE } from "@/server/auth/sessions";
import { getDb } from "@/server/db";
import { applications, documents, hospitals, sessions, stageSubmissions } from "@/server/db/schema";
import { submitRequest } from "@/server/request/service";
import { decide } from "@/server/review/service";
import { getUploads, saveUpload, submitApplication } from "@/server/student/service";
import { createUserForEachRole, setUpTestDatabase } from "./test-database";

// Every role against every API route and every kind of document, on the production build.
setUpTestDatabase();

type Account = Awaited<ReturnType<typeof createUserForEachRole>>[number];
let accounts: Account[];
let dir: string;
let origin: string;
let server: ReturnType<typeof Bun.spawn>;
let pages = 0;
const cookies = new Map<Role, string>();
const fileIds = new Map<DocumentKind, string>();
const user = (role: Role) => accounts.find((account) => account.role === role)!;

async function pdf() {
  const doc = await PDFDocument.create();
  doc.addPage([300 + ++pages, 400]);
  return doc.save();
}

/** Takes one application through all five stages, so that every kind of document exists. */
async function complete() {
  const student = user("STUDENT");
  await saveUpload(student.id, "FSU_LETTER", "letter.pdf", await pdf());
  await saveUpload(student.id, "STUDENT_ID", "id.pdf", await pdf());
  const uploads = await getUploads(student.id);
  const upload = (kind: string) => uploads.find((u) => u.kind === kind)!.id;
  const id = await submitApplication(student, { letter: upload("FSU_LETTER"), idCard: upload("STUDENT_ID") });

  const approve = async (role: Role) => {
    const [application] = await getDb().select().from(applications).where(eq(applications.id, id));
    const [row] = await getDb().select().from(stageSubmissions)
      .where(and(eq(stageSubmissions.applicationId, id), eq(stageSubmissions.stage, application!.currentStage)))
      .orderBy(desc(stageSubmissions.attempt)).limit(1);
    await decide(user(role), row!.id, { type: "APPROVE", comment: "", file: { name: "s.pdf", bytes: await pdf() } });
  };
  await approve("COLLEGE_ADMIN");
  await approve("ACADEMIC_WING");
  await approve("CAMPUS_CHIEF");
  await approve("TU_ADMIN");
  const [hospital] = await getDb().select().from(hospitals);
  await submitRequest(student, {
    hospitalId: hospital!.id, note: "",
    tests: [{ name: "X-ray", slip: { name: "slip.pdf", bytes: await pdf() } }],
  });
  await approve("HOSPITAL");

  for (const file of await getDb().select().from(documents)) fileIds.set(file.kind, file.id);
}

beforeAll(async () => {
  if (!existsSync(".next/BUILD_ID")) throw new Error("Run `bun run build` first.");
  dir = await mkdtemp(path.join(tmpdir(), "insured-"));
  process.env.STORAGE_DIR = dir;
  accounts = await createUserForEachRole();
  await complete();
  for (const role of ROLES)
    cookies.set(role, `${SESSION_COOKIE}=${(await createSession(user(role).id)).token}`);

  const probe = Bun.serve({ port: 0, fetch: () => new Response() });
  origin = `http://localhost:${probe.port}`;
  await probe.stop(true);
  server = Bun.spawn(["node", "node_modules/next/dist/bin/next", "start", "-p", new URL(origin).port], {
    env: { ...process.env, NODE_ENV: "production" },
    stdout: "ignore",
    stderr: "ignore",
  });
  for (let i = 0; i < 150; i++) {
    if (await fetch(origin).then((r) => r.ok, () => false)) return;
    await Bun.sleep(200);
  }
  throw new Error("The server did not start.");
}, 60_000);

afterAll(async () => {
  server?.kill();
  await server?.exited;
  delete process.env.STORAGE_DIR;
  await rm(dir, { recursive: true, force: true });
});

const call = (url: string, { role, method = "GET", from = origin }: { role?: Role; method?: string; from?: string } = {}) =>
  fetch(origin + url, {
    method,
    headers: { cookie: role ? cookies.get(role)! : "", ...(method !== "GET" && { origin: from }) },
    body: method === "GET" ? undefined : new FormData(),
    redirect: "manual",
  });

describe("documents", () => {
  const readable: Record<Role, DocumentKind[]> = {
    STUDENT: DOCUMENT_KINDS.filter((kind) => kind !== "CAMPUS_LETTER"),
    COLLEGE_ADMIN: ["FSU_LETTER", "STUDENT_ID", "STAMPED_FSU_LETTER"],
    ACADEMIC_WING: ["STAMPED_FSU_LETTER", "STUDENT_ID", "CAMPUS_LETTER"],
    CAMPUS_CHIEF: ["CAMPUS_LETTER", "STUDENT_ID", "SIGNED_CAMPUS_LETTER"],
    TU_ADMIN: ["SIGNED_CAMPUS_LETTER", "STUDENT_ID", "TU_LETTER"],
    HOSPITAL: ["TU_LETTER", "DOCTOR_SLIP", "APPROVAL_SLIP"],
  };

  for (const role of ROLES)
    for (const kind of DOCUMENT_KINDS) {
      const expected = readable[role].includes(kind) ? 200 : 404;
      test(`${role} ${kind} answers ${expected}`, async () => {
        const response = await call(`/api/documents/${fileIds.get(kind)}?download=1`, { role });
        expect(response.status).toBe(expected);
      });
    }

  test("nobody reads without a session", async () => {
    for (const id of fileIds.values()) expect((await call(`/api/documents/${id}`)).status).toBe(401);
  });
});

// An allowed role gets past the guard and then fails on the empty body or unknown id.
describe("routes", () => {
  const id = "00000000-0000-4000-8000-000000000000";
  const routes: { method: string; url: string; allowed: readonly Role[] }[] = [
    { method: "GET", url: "/api/notifications/unread", allowed: ROLES },
    { method: "GET", url: `/api/documents/${id}`, allowed: ROLES },
    { method: "GET", url: "/api/letter-template", allowed: ["STUDENT"] },
    { method: "GET", url: "/api/letter-template?form=CAMPUS", allowed: ["ACADEMIC_WING"] },
    { method: "GET", url: "/api/letter-template?form=TU", allowed: ["TU_ADMIN"] },
    { method: "GET", url: "/api/letter-template?form=OPD", allowed: ["HOSPITAL"] },
    { method: "GET", url: "/api/letter-template?form=nope", allowed: [] },
    { method: "GET", url: "/api/stamp", allowed: ["COLLEGE_ADMIN", "CAMPUS_CHIEF", "TU_ADMIN"] },
    { method: "GET", url: `/api/uploads/${id}`, allowed: ["STUDENT"] },
    { method: "PUT", url: "/api/draft", allowed: ["STUDENT"] },
    { method: "POST", url: "/api/uploads", allowed: ["STUDENT"] },
    { method: "POST", url: "/api/requests", allowed: ["STUDENT"] },
    { method: "POST", url: `/api/submissions/${id}/decision`, allowed: ROLES },
  ];

  for (const { method, url, allowed } of routes) {
    test(`${method} ${url} without a session answers 401`, async () => {
      expect((await call(url, { method })).status).toBe(401);
    });
    for (const role of ROLES)
      test(`${method} ${url} as ${role}`, async () => {
        const { status } = await call(url, { method, role });
        if (allowed.includes(role)) expect([401, 403, 500]).not.toContain(status);
        else expect(status).toBe(403);
      });
    if (method !== "GET")
      test(`${method} ${url} refuses other origins`, async () => {
        for (const from of ["https://evil.example", "null"])
          expect((await call(url, { method, role: "STUDENT", from })).status).toBe(403);
      });
  }
});

test("the production build serves the stamp, and only through its route", async () => {
  for (const [role, file] of [
    ["COLLEGE_ADMIN", "stamp.png"], ["CAMPUS_CHIEF", "campus_stamp.png"], ["TU_ADMIN", "tu_stamp.png"],
  ] as const) {
    const response = await call("/api/stamp", { role });
    expect([response.status, response.headers.get("content-type")]).toEqual([200, "image/png"]);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.bytes()).toEqual(await Bun.file(`assets/${file}`).bytes());
  }
  for (const url of ["/stamp.png", "/assets/stamp.png", "/assets/tu_stamp.png"]) expect((await call(url)).status).toBe(404);
});

test("every response carries the security headers", async () => {
  for (const url of ["/", "/login", "/api/notifications/unread", "/missing"]) {
    const { headers } = await call(url);
    expect(headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(headers.get("content-security-policy")).toContain("connect-src 'self' blob:");
    expect(headers.get("x-content-type-options")).toBe("nosniff");
    expect(headers.get("referrer-policy")).toBe("same-origin");
    expect(headers.get("strict-transport-security")).toContain("max-age");
  }
});

test("an expired session is refused", async () => {
  await getDb().update(sessions).set({ expiresAt: new Date(Date.now() - 1000) });
  expect((await call("/api/notifications/unread", { role: "STUDENT" })).status).toBe(401);
});