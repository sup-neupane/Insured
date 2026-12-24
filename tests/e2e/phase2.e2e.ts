import { expect, test } from "@playwright/test";

// Needs a student with no application: E2E_ROLL and E2E_PASSWORD (password already changed).
test("edit, save, reload, download, upload, submit", async ({ page }, info) => {
  await page.goto("/login?as=student");
  await page.locator('input[name="identifier"]').fill(process.env.E2E_ROLL!);
  await page.locator('input[name="password"]').fill(process.env.E2E_PASSWORD!);
  await page.locator('input[name="password"]').press("Enter");
  await page.waitForURL("**/student");

  await page.goto("/student/letter");
  await page.getByRole("button", { name: "Add text" }).first().click();
  const text = "श्रीमान् क्याम्पस प्रमुख ज्यू, विद्यार्थी बिमा";
  await page.getByRole("textbox").last().fill(text);
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Draft saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("textbox").last()).toHaveValue(text);

  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF" }).click();
  const file = info.outputPath("letter.pdf");
  await (await pending).saveAs(file);

  await page.goto("/student/submit");
  await page.getByLabel("Completed FSU letter").setInputFiles(file);
  await expect(page.locator('input[name="letter"]')).toHaveCount(1);
  await page.getByLabel("Student ID card").setInputFiles(file);
  await page.getByRole("button", { name: "Submit to Campus Admin" }).click();
  await expect(page.getByRole("heading", { name: "With Campus Admin" })).toBeVisible();
});