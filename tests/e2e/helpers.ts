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

/** Uploads a photo of a signature: blue ink on unevenly lit paper. */
export async function sign(page: Page, label: string) {
  const photo = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 1600, height: 1000 });
    const ctx = canvas.getContext("2d")!;
    const paper = ctx.createLinearGradient(0, 0, 1600, 1000);
    paper.addColorStop(0, "#f4f1ea");
    paper.addColorStop(1, "#8f8c86");
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, 1600, 1000);
    ctx.strokeStyle = "#1c2b6b";
    ctx.lineWidth = 12;
    ctx.beginPath();
    for (let i = 0; i <= 300; i++) ctx.lineTo(400 + i * 2.6, 500 + 130 * Math.sin(i / 14) * Math.cos(i / 90));
    ctx.stroke();
    return canvas.toDataURL("image/jpeg", 0.85).split(",")[1]!;
  });
  await page.getByLabel(label, { exact: true }).setInputFiles({ name: "sign.jpg", mimeType: "image/jpeg", buffer: Buffer.from(photo, "base64") });
  const image = page.getByRole("img", { name: "Your signature" });
  await expect(image).toBeVisible();
  // Only the ink is left: cut to its edges, with a transparent background.
  const { ratio, clear } = await image.evaluate((element: HTMLImageElement) => {
    const canvas = Object.assign(document.createElement("canvas"), { width: element.naturalWidth, height: element.naturalHeight });
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(element, 0, 0);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return { ratio: canvas.width / canvas.height, clear: data.filter((v, i) => i % 4 === 3 && v < 20).length / (data.length / 4) };
  });
  expect(ratio).toBeGreaterThan(2.4);
  expect(ratio).toBeLessThan(3.6);
  expect(clear).toBeGreaterThan(0.7);
}

/** Fills in everything on the FSU letter, with a signature. */
export async function fillLetter(page: Page, reason = REASON) {
  await page.getByLabel("Year (B.S.)").fill("2083");
  await page.getByLabel("Month").fill("9");
  await page.getByLabel("Day").fill("11");
  await page.getByLabel("Reason").fill(reason);
  await page.getByLabel("Name").fill("राम बहादुर थापा");
  await sign(page, "Signature");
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
  if (await page.getByLabel("Your signature", { exact: true }).count()) {
    await expect(page.getByRole("button", { name: "Confirm and send" })).toBeDisabled();
    await sign(page, "Your signature");
  }
  await page.getByRole("button", { name: "Confirm and send" }).click();
  await expect(page.getByText("Approved. The student is notified.")).toBeVisible();
}
