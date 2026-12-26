import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { PDFDocument } from "pdf-lib";
import { ROLES, type Role, type Stage } from "@/lib/domain";
import { getDb } from "@/server/db";
import { applicationEvents, documents, hospitals, sessions, stageSubmissions, users } from "@/server/db/schema";
import { getUploads, saveUpload, submitApplication } from "@/server/student/service";
import { DASHBOARDS, PAGE_ROLES, type ProtectedPage } from "@/server/authorization/policy";
import { createUserForEachRole, PASSWORD, setUpTestDatabase } from "./test-database";

// Runs the production build and submits the real forms the way a browser without JavaScript does.
setUpTestDatabase();

let storage: string;
let origin: string;
let server: ReturnType<typeof Bun.spawn>;
let accounts: Awaited<ReturnType<typeof createUserForEachRole>>;

beforeAll(async () => {
  if (!existsSync(".next/BUILD_ID")) throw new Error("Run `bun run build` first.");
  storage = await mkdtemp(path.join(tmpdir(), "insured-"));
  process.env.STORAGE_DIR = storage;
  accounts = await createUserForEachRole();

  const probe = Bun.serve({ port: 0, fetch: () => new Response() });
  origin = `http://localhost:${probe.port}`;
  await probe.stop(true);
  server = Bun.spawn(["node", "node_modules/next/dist/bin/next", "start", "-p", new URL(origin).port], {
    env: { ...process.env, NODE_ENV: "production" },
    stdout: "ignore",
    stderr: "inherit",
  });
  for (let i = 0; i < 150; i++) {
    if (await fetch(origin).then((r) => r.ok, () => false)) return;
    await Bun.sleep(200);
  }
  throw new Error("The server did not start.");
}, 40_000);

afterAll(async () => {
  server?.kill();
  await server?.exited;
  delete process.env.STORAGE_DIR;
  await rm(storage, { recursive: true, force: true });
});

const get = (path: string, cookie = "") =>
  fetch(origin + path, { headers: { cookie }, redirect: "manual" });

const attribute = (tag: string, name: string) =>
  tag.match(new RegExp(` ${name}="([^"]*)"`))?.[1]
    ?.replaceAll("&quot;", '"')
    .replaceAll("&amp;", "&");

/** Loads a page, fills in the form containing `marker`, and posts it. */
async function submit(path: string, marker: string, values: Record<string, string>, cookie = "") {
  const html = await (await get(path, cookie)).text();
  const form = html.match(/<form[\s\S]*?<\/form>/g)?.find((candidate) => candidate.includes(marker));
  if (!form) throw new Error(`No form with "${marker}" on ${path}`);
  const body = new FormData();
  for (const tag of form.match(/<input[^>]*type="hidden"[^>]*>/g) ?? []) {
    body.set(attribute(tag, "name")!, attribute(tag, "value") ?? "");
  }
  for (const [name, value] of Object.entries(values)) body.set(name, value);
  return fetch(origin + path, { method: "POST", body, headers: { cookie, origin }, redirect: "manual" });
}

const sessionOf = (response: Response) =>
  response.headers.getSetCookie().map((c) => c.split(";")[0]!).find((c) => /^insured_session=.+/.test(c)) ?? "";

function login(role: Role, { password = PASSWORD, next = "" } = {}) {
  const query = new URLSearchParams({ as: role === "STUDENT" ? "student" : "staff", ...(next && { next }) });
  return submit(`/login?${query}`, 'name="password"', { identifier: role.toLowerCase(), password });
}

const location = (response: Response) => response.headers.get("location")?.replace(origin, "");

describe("logged out", () => {
  test("the home page is public", async () => {
    const response = await get("/");
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("Your paperwork, made simple");
  });

  for (const page of Object.keys(PAGE_ROLES)) {
    test(`${page} redirects to login`, async () => {
      const response = await get(page);
      expect(response.status).toBe(307);
      expect(location(response)).toBe(`/login?next=${encodeURIComponent(page)}`);
    });
  }

  test("a made-up session cookie is worth nothing", async () => {
    expect((await get("/student", "insured_session=made-up")).status).toBe(307);
  });
});

for (const role of ROLES) {
  describe(role, () => {
    let cookie: string;

    test("logs in and lands on its own dashboard", async () => {
      const response = await login(role);
      expect(response.status).toBe(303);
      expect(location(response)).toBe(DASHBOARDS[role]);
      cookie = sessionOf(response);

      const [header] = response.headers.getSetCookie().filter((c) => c.startsWith("insured_session=") && !c.includes("1970"));
      expect(header).toContain("HttpOnly");
      expect(header).toContain("Secure");
      expect(header?.toLowerCase()).toContain("samesite=lax");
    });

    for (const page of Object.keys(PAGE_ROLES) as ProtectedPage[]) {
      const allowed = (PAGE_ROLES[page] as readonly Role[]).includes(role);
      const expected = !allowed ? 403 : page === "/admin" ? 307 : 200;
      test(`${page} answers ${expected}`, async () => {
        const response = await get(page, cookie);
        expect(response.status).toBe(expected);
        if (page === "/admin" && allowed) expect(location(response)).toBe(DASHBOARDS[role]);
        const html = await response.text();
        if (expected === 403) {
          expect(html).toContain("not your portal");
          expect(html).not.toContain("Nothing waiting");
        }
        if (page === DASHBOARDS[role]) {
          expect(html).toMatch(/Nothing waiting|No application yet/);
          expect(html).toContain("Log out");
        }
      });
    }

    test("logout ends the session on the server, not only in the browser", async () => {
      const response = await submit(DASHBOARDS[role], "Log out", {}, cookie);
      expect(response.status).toBe(303);
      expect(location(response)).toBe("/login?notice=logged-out");
      expect((await get(DASHBOARDS[role], cookie)).status).toBe(307);
    });
  });
}

describe("login form", () => {
  test("a wrong password shows an error and sets no session", async () => {
    const response = await login("STUDENT", { password: "wrong password" });
    expect(sessionOf(response)).toBe("");
    expect(await response.text()).toContain("Wrong roll number or password.");
  });

  test("next is followed only to an allowed page of this app", async () => {
    expect(location(await login("TU_ADMIN", { next: "/notifications" }))).toBe("/notifications");
    expect(location(await login("STUDENT", { next: "/admin" }))).toBe("/student");
    expect(location(await login("STUDENT", { next: "https://evil.test" }))).toBe("/student");
  });

  test("a form posted from another site is refused", async () => {
    const html = await (await get("/login")).text();
    const body = new FormData();
    for (const tag of html.match(/<input[^>]*type="hidden"[^>]*>/g) ?? []) {
      body.set(attribute(tag, "name")!, attribute(tag, "value") ?? "");
    }
    body.set("identifier", "student");
    body.set("password", PASSWORD);
    const response = await fetch(`${origin}/login`, {
      method: "POST",
      body,
      headers: { origin: "https://evil.test" },
      redirect: "manual",
    });
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(sessionOf(response)).toBe("");
  });
});

describe("temporary password", () => {
  test("blocks every page until it is changed", async () => {
    const student = accounts.find((account) => account.role === "STUDENT")!;
    await getDb().update(users).set({ mustChangePassword: true }).where(eq(users.id, student.id));

    const response = await login("STUDENT");
    expect(location(response)).toBe("/change-password");
    const cookie = sessionOf(response);
    for (const page of ["/student", "/notifications", "/admin", "/login"]) {
      expect(location(await get(page, cookie))).toBe("/change-password");
    }

    const next = "my own new password";
    const changed = await submit(
      "/change-password",
      'name="confirm"',
      { current: PASSWORD, next, confirm: next },
      cookie,
    );
    expect(location(changed)).toBe("/student?notice=password-changed");
    expect((await get("/student", sessionOf(changed))).status).toBe(200);
    expect((await get("/student", cookie)).status).toBe(307);
    expect(await getDb().$count(sessions, eq(sessions.userId, student.id))).toBe(1);
  });
});

describe("approvals", () => {
  let pages = 0;
  async function pdf() {
    const doc = await PDFDocument.create();
    doc.addPage([300 + ++pages, 400]);
    return doc.save();
  }
  async function student(rollNumber: string) {
    const { passwordHash } = accounts[0]!;
    const [row] = await getDb().insert(users).values({
      role: "STUDENT", rollNumber, fullName: `Student ${rollNumber}`, campus: "Pulchowk Campus",
      passwordHash, mustChangePassword: false,
    }).returning();
    const response = await submit("/login?as=student", 'name="password"', { identifier: rollNumber, password: PASSWORD });
    return { ...row!, cookie: sessionOf(response) };
  }
  const staff = async (role: Role) => sessionOf(await login(role));
  const waiting = async (applicationId: string, stage: Stage) =>
    (await getDb().select().from(stageSubmissions)
      .where(and(eq(stageSubmissions.applicationId, applicationId), eq(stageSubmissions.stage, stage))))[0]!.id;
  function decide(id: string, cookie: string, fields: Record<string, string | File>, from = origin) {
    const body = new FormData();
    for (const [name, value] of Object.entries(fields)) body.set(name, value);
    return fetch(`${origin}/api/submissions/${id}/decision`, {
      method: "POST", body, headers: { cookie, ...(from && { origin: from }) }, redirect: "manual",
    });
  }
  const scan = async () => new File([(await pdf()) as BlobPart], "scan.pdf");

  test("three offices approve over HTTP, and the unsigned letter stays hidden", async () => {
    const owner = await student("HTTP1");
    const other = await student("HTTP2");
    await saveUpload(owner.id, "FSU_LETTER", "letter.pdf", await pdf());
    await saveUpload(owner.id, "STUDENT_ID", "id.pdf", await pdf());
    const uploads = await getUploads(owner.id);
    const applicationId = await submitApplication(owner, {
      letter: uploads.find((u) => u.kind === "FSU_LETTER")!.id,
      idCard: uploads.find((u) => u.kind === "STUDENT_ID")!.id,
    });
    const [admin, wing, chief] = await Promise.all((["COLLEGE_ADMIN", "ACADEMIC_WING", "CAMPUS_CHIEF"] as const).map(staff));

    const first = await waiting(applicationId, "COLLEGE_ADMIN");
    const approve = async () => ({ type: "APPROVE", file: await scan() });
    expect((await decide(first, "", await approve())).status).toBe(401);
    expect((await decide(first, admin!, await approve(), "https://evil.test")).status).toBe(403);
    expect((await decide(first, admin!, await approve(), "")).status).toBe(403);
    for (const cookie of [other.cookie, wing!, chief!])
      expect((await decide(first, cookie, await approve())).status).toBe(404);
    expect((await decide(first, owner.cookie, await approve())).status).toBe(409);
    expect((await decide(first, admin!, { type: "APPROVE" })).status).toBe(400);
    expect((await decide(first, admin!, { type: "REJECT" })).status).toBe(400);
    expect((await decide(first, admin!, { type: "SUBMIT" })).status).toBe(400);
    expect((await decide("nonsense", admin!, await approve())).status).toBe(404);
    expect(await (await get(`/admin/academic-wing?id=${applicationId}`, wing)).text()).toContain("Application not found");

    expect((await decide(first, admin!, await approve())).status).toBe(200);
    expect((await decide(first, admin!, await approve())).status).toBe(409);
    expect((await decide(await waiting(applicationId, "ACADEMIC_WING"), wing!, await approve())).status).toBe(200);

    const file = async (kind: "CAMPUS_LETTER" | "SIGNED_CAMPUS_LETTER") => (await getDb().select().from(documents)
      .where(and(eq(documents.applicationId, applicationId), eq(documents.kind, kind))))[0]!.id;
    const unsigned = await file("CAMPUS_LETTER");
    const queue = await (await get("/admin/campus-chief", chief)).text();
    expect(queue).toContain("Student HTTP1");
    expect(queue).toContain(unsigned);
    expect((await get(`/api/documents/${unsigned}`, chief)).status).toBe(200);
    expect((await get(`/api/documents/${unsigned}`, owner.cookie)).status).toBe(404);
    expect(await (await get("/student", owner.cookie)).text()).not.toContain(unsigned);

    expect((await decide(await waiting(applicationId, "CAMPUS_CHIEF"), chief!, await approve())).status).toBe(200);
    const signed = await file("SIGNED_CAMPUS_LETTER");
    expect(await (await get("/student", owner.cookie)).text()).toContain(`/api/documents/${signed}`);
    const download = await get(`/api/documents/${signed}`, owner.cookie);
    expect([download.status, download.headers.get("cache-control")]).toEqual([200, "private, no-store"]);
    expect((await get(`/api/documents/${signed}`, other.cookie)).status).toBe(404);
    expect((await get(`/api/documents/${unsigned}`, owner.cookie)).status).toBe(404);
  }, 20_000);

  test("a stamp position over HTTP: checked, stale ids refused, then saved", async () => {
    const owner = await student("HTTP5");
    await saveUpload(owner.id, "FSU_LETTER", "letter.pdf", await pdf());
    await saveUpload(owner.id, "STUDENT_ID", "id.pdf", await pdf());
    const uploads = await getUploads(owner.id);
    const applicationId = await submitApplication(owner, {
      letter: uploads.find((u) => u.kind === "FSU_LETTER")!.id,
      idCard: uploads.find((u) => u.kind === "STUDENT_ID")!.id,
    });
    const admin = await staff("COLLEGE_ADMIN");
    const id = await waiting(applicationId, "COLLEGE_ADMIN");
    const [letter] = await getDb().select().from(documents)
      .where(and(eq(documents.applicationId, applicationId), eq(documents.kind, "FSU_LETTER")));
    const stamp = (placement: unknown, sourceId = letter!.id) =>
      ({ type: "APPROVE", sourceId, placement: typeof placement === "string" ? placement : JSON.stringify(placement) });
    const good = { page: 0, x: 36, y: 36, w: 100 };

    for (const bad of ["not json", "null", {}, { ...good, page: 0.5 }, { ...good, x: -1 }, { ...good, w: 0 }, { ...good, x: 290 }, { ...good, page: 1 }])
      expect((await decide(id, admin, stamp(bad))).status).toBe(400);
    expect((await decide(id, admin, { type: "APPROVE", placement: JSON.stringify(good) })).status).toBe(400);
    expect((await decide(id, admin, { ...stamp(good), file: await scan() })).status).toBe(400);
    expect((await decide(id, admin, stamp(good, crypto.randomUUID()))).status).toBe(409);
    expect((await decide(id, admin, stamp(good), "https://evil.test")).status).toBe(403);
    expect((await decide(id, admin, stamp(good))).status).toBe(200);
    expect((await decide(id, admin, stamp(good))).status).toBe(409);
    const [stamped] = await getDb().select().from(documents)
      .where(and(eq(documents.applicationId, applicationId), eq(documents.kind, "STAMPED_FSU_LETTER")));
    expect([stamped!.originalName, stamped!.mimeType]).toEqual(["letter-stamped.pdf", "application/pdf"]);
  }, 20_000);

  test("TU and hospital over HTTP: no substitute letter, and medical data stays private", async () => {
    const owner = await student("HTTP3");
    const other = await student("HTTP4");
    await saveUpload(owner.id, "FSU_LETTER", "letter.pdf", await pdf());
    await saveUpload(owner.id, "STUDENT_ID", "id.pdf", await pdf());
    const uploads = await getUploads(owner.id);
    const applicationId = await submitApplication(owner, {
      letter: uploads.find((u) => u.kind === "FSU_LETTER")!.id,
      idCard: uploads.find((u) => u.kind === "STUDENT_ID")!.id,
    });
    const roles = ["COLLEGE_ADMIN", "ACADEMIC_WING", "CAMPUS_CHIEF", "TU_ADMIN", "HOSPITAL"] as const;
    const [admin, wing, chief, tu, hospital] = await Promise.all(roles.map(staff));
    const approve = async (stage: Stage, cookie: string) =>
      (await decide(await waiting(applicationId, stage), cookie, { type: "APPROVE", file: await scan() })).status;
    const only = async (kind: "SIGNED_CAMPUS_LETTER" | "TU_LETTER" | "DOCTOR_SLIP" | "APPROVAL_SLIP") => {
      const rows = await getDb().select().from(documents)
        .where(and(eq(documents.applicationId, applicationId), eq(documents.kind, kind)));
      expect(rows.length).toBe(1);
      return rows[0]!.id;
    };
    const [desk] = await getDb().select().from(users).where(eq(users.username, "hospital"));
    const send = (cookie: string, body: object, extra: Record<string, File> = {}, from = origin) => {
      const form = new FormData();
      form.set("request", JSON.stringify(body));
      for (const [name, value] of Object.entries(extra)) form.set(name, value);
      return fetch(`${origin}/api/requests`, { method: "POST", body: form, headers: { cookie, origin: from } });
    };
    const tests = { hospitalId: desk!.hospitalId, note: "", tests: [{ name: "Unique sugar test" }] };

    expect((await send(owner.cookie, tests)).status).toBe(409);
    expect(await approve("COLLEGE_ADMIN", admin!)).toBe(200);
    expect(await approve("ACADEMIC_WING", wing!)).toBe(200);
    expect(await approve("CAMPUS_CHIEF", chief!)).toBe(200);
    expect(await (await get("/student/request", owner.cookie)).status).toBe(307);

    // Forwarded without the student.
    const waitingForTu = await (await get("/student", owner.cookie)).text();
    expect(waitingForTu).toContain("Wait for TU");
    expect(waitingForTu).not.toContain("Submit to TU");
    const signed = await only("SIGNED_CAMPUS_LETTER");
    const [atTu] = await getDb().select().from(stageSubmissions).where(eq(stageSubmissions.attachedDocumentId, signed));
    expect(atTu!.stage).toBe("TU");
    const queue = await (await get(`/admin/tu?id=${applicationId}`, tu)).text();
    expect(queue).toContain(signed);
    expect(queue).toContain(atTu!.idCardDocumentId!);
    expect(await approve("TU", tu!)).toBe(200);
    const letter = await only("TU_LETTER");
    expect((await get(`/api/documents/${letter}?download=1`, owner.cookie)).status).toBe(200);

    expect((await get("/student/request", owner.cookie)).status).toBe(200);
    const slip = { "slip-0": await scan(), letter: await scan() };
    expect((await send("", tests, slip)).status).toBe(401);
    expect((await send(tu!, tests, slip)).status).toBe(403);
    expect((await send(owner.cookie, tests, slip, "https://evil.test")).status).toBe(403);
    expect((await send(other.cookie, tests, slip)).status).toBe(409);
    expect((await send(owner.cookie, { ...tests, tests: [] }, slip)).status).toBe(400);
    expect((await send(owner.cookie, tests, slip)).status).toBe(200);
    expect((await send(owner.cookie, tests, slip)).status).toBe(409);
    const doctorSlip = await only("DOCTOR_SLIP");
    const [atHospital] = await getDb().select().from(stageSubmissions)
      .where(eq(stageSubmissions.attachedDocumentId, letter));
    expect(atHospital!.stage).toBe("HOSPITAL");

    const page = await get("/hospital", hospital);
    expect(page.headers.get("cache-control")).toContain("no-store");
    expect(await page.text()).toContain("Unique sugar test");
    const read = await get(`/api/documents/${doctorSlip}`, hospital);
    expect([read.status, read.headers.get("cache-control")]).toEqual([200, "private, no-store"]);
    expect(new TextDecoder().decode((await read.bytes()).slice(0, 5))).toBe("%PDF-");
    for (const cookie of [other.cookie, admin!, wing!, chief!, tu!])
      expect((await get(`/api/documents/${doctorSlip}`, cookie)).status).toBe(404);
    const tuPage = await (await get(`/admin/tu?id=${applicationId}`, tu)).text();
    expect(tuPage).toContain("Now at Hospital");
    expect(tuPage).not.toContain("Unique sugar test");
    expect(tuPage).not.toContain(doctorSlip);
    expect(tuPage).not.toContain("Test Hospital");

    const [branch] = await getDb().insert(hospitals).values({ name: "HTTP Hospital" }).returning();
    await getDb().insert(users).values({
      role: "HOSPITAL", username: "http.desk", fullName: "Desk", hospitalId: branch!.id,
      passwordHash: accounts[0]!.passwordHash, mustChangePassword: false,
    });
    const outsider = sessionOf(
      await submit("/login?as=staff", 'name="password"', { identifier: "http.desk", password: PASSWORD }));
    expect(await (await get(`/hospital?id=${applicationId}`, outsider)).text()).toContain("Application not found");
    for (const file of [doctorSlip, letter])
      expect((await get(`/api/documents/${file}`, outsider)).status).toBe(404);
    expect(await approve("HOSPITAL", outsider)).toBe(404);

    expect(await approve("HOSPITAL", hospital!)).toBe(200);
    expect(await (await get("/student", owner.cookie)).text()).toContain(await only("APPROVAL_SLIP"));
    expect((await send(owner.cookie, tests)).status).toBe(409);
    expect(await (await get(`/student?id=${applicationId}`, other.cookie)).text()).toContain("Application not found");
    const reads = await getDb().select().from(applicationEvents)
      .where(and(eq(applicationEvents.type, "DOWNLOADED"), eq(applicationEvents.documentId, doctorSlip)));
    expect(reads.map((e) => e.actorRole)).toEqual(["HOSPITAL"]);
  }, 30_000);
});
