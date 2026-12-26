import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { approve, login, openQueue, openStamp, sign } from "./helpers";

// Needs a student with no application, and one account per campus office at the same campus:
// E2E_ROLL, E2E_ADMIN, E2E_WING, E2E_CHIEF, all with E2E_PASSWORD (already changed).

const stamp = (page: Page) => page.getByRole("button", { name: "Stamp", exact: true });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

/** Where the stamp is, in points of its page. */
async function position(page: Page) {
  const box = (await stamp(page).boundingBox())!;
  const sheet = (await page.locator(".sheet", { has: page.locator(".stamp") }).boundingBox())!;
  const scale = sheet.width / 400;
  return { x: (box.x - sheet.x) / scale, y: (box.y - sheet.y) / scale, w: box.width / scale, h: box.height / scale };
}
async function expectAt(page: Page, expected: { x: number; y: number; w?: number }) {
  await expect.poll(async () => {
    const at = await position(page);
    return Math.max(Math.abs(at.x - expected.x), Math.abs(at.y - expected.y), Math.abs(at.w - (expected.w ?? at.w)));
  }).toBeLessThan(1);
}
async function drag(page: Page, target: ReturnType<Page["locator"]>, dx: number, dy: number) {
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy, { steps: 5 });
  await page.mouse.up();
}
/** Keeps the bytes of every PDF the page previews, to compare them with the saved file. */
const recordPreviews = (page: Page) => page.addInitScript(() => {
  const create = URL.createObjectURL.bind(URL);
  URL.createObjectURL = (blob: Blob) => {
    if (blob.type === "application/pdf")
      void blob.arrayBuffer().then((b) => { (window as unknown as { previewed: number[] }).previewed = [...new Uint8Array(b)]; });
    return create(blob);
  };
});
const previewed = (page: Page) => page.evaluate(() => (window as unknown as { previewed: number[] }).previewed);

async function savedFile(page: Page, label: string) {
  const pending = page.waitForEvent("download");
  await page.locator("a.item", { hasText: label }).first().click();
  return readFile((await (await pending).path())!);
}

/** A missing stamp and a refused decision are shown, and the scan stays possible. */
async function failures(page: Page) {
  await openQueue(page);
  await page.route("**/api/stamp", (route) => route.fulfill({ status: 404, json: { error: "assets/stamp.png is missing on the server." } }));
  await button(page, "Approve").click();
  await expect(page.getByText("stamp.png is missing on the server. You can cancel")).toBeVisible();
  await expect(button(page, "Confirm and send")).toBeDisabled();
  await button(page, "Cancel").click();
  await expect(page.getByLabel("Stamped FSU letter")).toBeVisible();
  await page.unroute("**/api/stamp");

  await page.route("**/decision", (route) => route.fulfill({ status: 409, json: { error: "Already decided." } }));
  await openStamp(page);
  await button(page, "Confirm and send").click();
  await expect(page.getByText("Already decided.")).toBeVisible();
  await expect(button(page, "Confirm and send")).toBeEnabled();
  await page.unroute("**/decision");
}

test("place, drag, resize, nudge, reset, preview, go back, cancel, confirm", async ({ browser }, info) => {
  test.setTimeout(150_000);
  const student = await login(browser, "student", process.env.E2E_ROLL!);
  const [admin, wing, chief] = (await Promise.all(
    ["E2E_ADMIN", "E2E_WING", "E2E_CHIEF"].map((name) => login(browser, "staff", process.env[name]!)),
  )) as [Page, Page, Page];

  const letter = await PDFDocument.create();
  letter.addPage([400, 500]).drawText("Page one", { x: 40, y: 250 });
  letter.addPage([400, 500]).drawText("Page two", { x: 40, y: 250 });
  await student.goto("/student/submit");
  await student.getByLabel("Completed FSU letter")
    .setInputFiles({ name: "fsu.pdf", mimeType: "application/pdf", buffer: Buffer.from(await letter.save()) });
  await expect(student.locator('input[name="letter"]')).toHaveCount(1);
  await student.getByLabel("Student ID card")
    .setInputFiles({ name: "card.png", mimeType: "image/png", buffer: await readFile("assets/stamp.png") });
  await expect(student.locator('input[name="idCard"]')).toHaveCount(1);
  await student.getByRole("button", { name: "Submit to Campus Admin" }).click();
  await expect(student.getByRole("heading", { name: "With Campus Admin" })).toBeVisible();

  await failures(admin);
  let decisions = 0;
  admin.on("request", (request) => { if (request.url().endsWith("/decision")) decisions++; });
  await recordPreviews(admin);
  await openStamp(admin);
  await expect(admin.getByText("only before you confirm")).toBeVisible();
  await expectAt(admin, { x: 36, y: 36, w: 100 });
  await expect(button(admin, "Reset position")).toBeDisabled();

  const start = await position(admin);
  const scale = (await stamp(admin).boundingBox())!.width / 100;
  await drag(admin, stamp(admin), 100 * scale, 60 * scale);
  await expectAt(admin, { x: 136, y: 96, w: 100 });
  // The stamp keeps the keyboard after a drag.
  await admin.keyboard.press("ArrowRight");
  await admin.keyboard.press("Shift+ArrowDown");
  await expectAt(admin, { x: 137, y: 106 });
  await drag(admin, admin.getByLabel("Resize stamp"), 40 * scale, 40 * scale);
  const resized = await position(admin);
  expect(resized.w).toBeGreaterThan(130);
  expect(resized.h / resized.w).toBeCloseTo(start.h / start.w, 1);
  await drag(admin, stamp(admin), 5000, 0);
  expect((await position(admin)).x + resized.w).toBeLessThan(400.5);

  await button(admin, "Reset position").click();
  await expectAt(admin, { x: 36, y: 36, w: 100 });
  await button(admin, "Move stamp here").click();
  await expect(admin.getByRole("region", { name: "Page 2" }).locator(".stamp")).toBeVisible();
  await drag(admin, stamp(admin), 50 * scale, 20 * scale);
  const placed = await position(admin);
  await admin.screenshot({ path: info.outputPath("place.png"), fullPage: true });

  await button(admin, "Preview final").click();
  await expect(admin.getByRole("heading", { name: "Check the stamped letter" })).toBeVisible();
  await expect(stamp(admin)).toHaveCount(0);
  await button(admin, "Back to edit").click();
  await expectAt(admin, placed);

  // Cancelling saves nothing: the letter still waits.
  await button(admin, "Cancel").click();
  await expect(button(admin, "Approve")).toBeVisible();
  expect(decisions).toBe(0);
  await openQueue(admin);
  await expect(button(admin, "Approve")).toBeVisible();
  await expect(admin.locator("a.item", { hasText: "Stamped FSU letter" })).toHaveCount(0);

  await openStamp(admin);
  await button(admin, "Zoom in").click();
  await drag(admin, stamp(admin), 70, 90);
  await button(admin, "Preview final").click();
  await expect(admin.locator(".card canvas")).toHaveCount(2);
  const preview = await previewed(admin);
  await admin.screenshot({ path: info.outputPath("preview.png"), fullPage: true });
  await button(admin, "Confirm and send").click();
  await expect(admin.getByText("Approved. The student is notified.")).toBeVisible();
  expect(decisions).toBe(1);
  await admin.getByRole("link", { name: "Approved", exact: true }).click();
  await expect(admin.getByRole("heading", { name: "Now at Academic Wing" })).toBeVisible();
  // The saved file is the previewed one, byte for byte.
  expect(Buffer.from(preview).equals(await savedFile(admin, "Stamped FSU letter"))).toBe(true);

  await wing.reload();
  for (const name of ["Stamped FSU letter", "Student ID card"])
    await expect(wing.getByRole("region", { name })).toBeVisible();
  await wing.screenshot({ path: info.outputPath("wing.png"), fullPage: true });
  await approve(wing, "Campus letter", "Approve and send letter and ID card to Campus Chief");

  // Campus Chief on a phone, by touch.
  const phone = await chief.context().browser()!.newContext({
    storageState: await chief.context().storageState(), viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
  });
  const mobile = await phone.newPage();
  await mobile.goto("/admin/campus-chief");
  await openStamp(mobile);
  await stamp(mobile).scrollIntoViewIfNeeded();
  const before = (await stamp(mobile).boundingBox())!;
  const touch = await phone.newCDPSession(mobile);
  const [x, y] = [before.x + 10, before.y + 10];
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  for (const step of [10, 25, 40])
    await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x - step, y: y - step }] });
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect.poll(async () => {
    const now = (await stamp(mobile).boundingBox())!;
    return [Math.round(now.x - before.x), Math.round(now.y - before.y)];
  }).toEqual([-40, -40]);
  for (const width of [390, 480, 760]) {
    await mobile.setViewportSize({ width, height: 844 });
    await expect(stamp(mobile)).toBeVisible();
    expect(await mobile.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await mobile.screenshot({ path: info.outputPath(`chief-${width}.png`), fullPage: true });
  }
  await sign(mobile, "Your signature");
  await expect(button(mobile, "Signature")).toBeVisible();
  await button(mobile, "Confirm and send").click();
  await expect(mobile.getByText("Approved. The student is notified.")).toBeVisible();
  await student.goto("/student");
  await expect(student.getByText("Wait for TU")).toBeVisible();
});
