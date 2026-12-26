import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { fillLetter, REASON } from "./helpers";

// Needs a student with no application: E2E_ROLL and E2E_PASSWORD (password already changed).
test("fill in, sign, save, reload, download, upload, submit", async ({ page }, info) => {
  await page.goto("/login?as=student");
  await page.locator('input[name="identifier"]').fill(process.env.E2E_ROLL!);
  await page.locator('input[name="password"]').fill(process.env.E2E_PASSWORD!);
  await page.locator('input[name="password"]').press("Enter");
  await page.waitForURL("**/student");

  await page.goto("/student/letter");
  await page.getByRole("button", { name: "Download PDF" }).click();
  await expect(page.getByText("Sign in the box.")).toBeVisible();
  await expect(page.getByText("Enter your reason.")).toBeVisible();

  await page.getByLabel("Reason").fill("धेरै लामो कारण ".repeat(25));
  await expect(page.getByText("The reason is too long.")).toBeVisible();
  await fillLetter(page);
  await expect(page.getByText("The reason is too long.")).toHaveCount(0);
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Draft saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Reason")).toHaveValue(REASON);
  await expect(page.getByRole("img", { name: "Signature" }).locator("path")).toHaveCount(1);
  await expect(page.locator("canvas")).toBeVisible();
  await page.screenshot({ path: info.outputPath("letter.png"), fullPage: true });

  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF" }).click();
  const file = info.outputPath("letter.pdf");
  await (await pending).saveAs(file);
  expect((await PDFDocument.load(await readFile(file))).getPageCount()).toBe(1);

  await page.goto("/student/submit");
  await page.getByLabel("Completed FSU letter").setInputFiles(file);
  await expect(page.locator('input[name="letter"]')).toHaveCount(1);
  await page.getByLabel("Student ID card").setInputFiles(file);
  await page.getByRole("button", { name: "Submit to Campus Admin" }).click();
  await expect(page.getByRole("heading", { name: "With Campus Admin" })).toBeVisible();
});