import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { eq } from "drizzle-orm";
import { ROLES, type Role } from "@/lib/domain";
import { getDb } from "@/server/db";
import { sessions, users } from "@/server/db/schema";
import { DASHBOARDS, PAGE_ROLES, type ProtectedPage } from "@/server/authorization/policy";
import { createUserForEachRole, PASSWORD, setUpTestDatabase } from "./test-database";

// Runs the production build and submits the real forms the way a browser without JavaScript does.
setUpTestDatabase();

let origin: string;
let server: ReturnType<typeof Bun.spawn>;
let accounts: Awaited<ReturnType<typeof createUserForEachRole>>;

beforeAll(async () => {
  if (!existsSync(".next/BUILD_ID")) throw new Error("Run `bun run build` first.");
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
