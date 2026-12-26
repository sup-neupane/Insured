import { expect, type Browser, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";

/** Shared by the browser tests. Every account uses E2E_PASSWORD, already changed. */

let pages = 0;
export async function pdf(name: string) {
  const doc = await PDFDocument.create();
  doc.addPage([400 + ++pages, 500]).drawText(name, { x: 40, y: 440 });
  return { name, mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) };
}

export async function login(browser: Browser, as: "student" | "staff", identifier: string): Promise<Page> {
  const context = await browser.newContext(as === "staff" ? { viewport: { width: 1280, height: 900 } } : {});
  const page = await context.newPage();
  await page.goto(`/login?as=${as}`);
  await page.locator('input[name="identifier"]').fill(identifier);
  await page.locator('input[name="password"]').fill(process.env.E2E_PASSWORD!);
  await page.locator('input[name="password"]').press("Enter");
  await page.waitForURL(/\/(student|hospital|admin\/.+)$/);
  return page;
}

export const REASON = "अचानक भएको दुर्घटनाले मेरो दैनिक जीवन";

/** Fills in everything on the FSU letter, with a drawn signature. */
export async function fillLetter(page: Page, reason = REASON) {
  await page.getByLabel("Year (B.S.)").fill("2083");
  await page.getByLabel("Month").fill("9");
  await page.getByLabel("Day").fill("11");
  await page.getByLabel("Reason").fill(reason);
  await page.getByLabel("Name").fill("राम बहादुर थापा");
  const pad = page.getByRole("img", { name: "Signature" });
  await pad.scrollIntoViewIfNeeded();
  const box = (await pad.boundingBox())!;
  const at = (x: number, y: number) => [box.x + box.width * x, box.y + box.height * y] as const;
  await page.mouse.move(...at(0.15, 0.6));
  await page.mouse.down();
  for (let i = 1; i <= 24; i++) await page.mouse.move(...at(0.15 + i * 0.028, 0.5 + 0.3 * Math.sin(i * 0.9)));
  await page.mouse.up();
  await expect(pad.locator("path")).toHaveCount(1);
}

export async function submitLetter(page: Page) {
  await page.goto("/student/submit");
  await page.getByLabel("Completed FSU letter").setInputFiles(await pdf("fsu.pdf"));
  await expect(page.locator('input[name="letter"]')).toHaveCount(1);
  await page.getByLabel("Student ID card").setInputFiles(await pdf("id.pdf"));
  await expect(page.locator('input[name="idCard"]')).toHaveCount(1);
  await page.getByRole("button", { name: "Submit to Campus Admin" }).click();
  await expect(page.getByRole("heading", { name: "With Campus Admin" })).toBeVisible();
}

/** Opens the queue again without the notice of the last decision, which would look like a new one. */
export const openQueue = (page: Page) => page.goto(new URL(page.url()).pathname);

export async function approve(page: Page, label: string, button: string) {
  await openQueue(page);
  await expect(page.locator("canvas").first()).toBeVisible();
  await page.getByLabel(label).setInputFiles(await pdf("scan.pdf"));
  await expect(page.getByRole("heading", { name: "Check the file before approving" })).toBeVisible();
  await expect(page.locator("form canvas")).toBeVisible();
  await page.getByRole("button", { name: button }).click();
  await expect(page.getByText("Approved. The student is notified.")).toBeVisible();
}

/** Opens the stamp placement and waits until the stamp is on the page. */
export async function openStamp(page: Page) {
  await openQueue(page);
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByRole("button", { name: "Stamp", exact: true })).toBeVisible();
}

export async function approveWithStamp(page: Page) {
  await openStamp(page);
  await page.getByRole("button", { name: "Confirm and send" }).click();
  await expect(page.getByText("Approved. The student is notified.")).toBeVisible();
}
