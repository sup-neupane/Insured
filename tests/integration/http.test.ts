import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { PDFDocument } from "pdf-lib";
import { ROLES, type Role } from "@/lib/domain";
import { getDb } from "@/server/db";
import { documents, sessions, stageSubmissions, users } from "@/server/db/schema";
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

describe("campus approvals", () => {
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
  const waiting = async (applicationId: string, stage: "COLLEGE_ADMIN" | "ACADEMIC_WING" | "CAMPUS_CHIEF") =>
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
});
