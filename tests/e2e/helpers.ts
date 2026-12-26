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
