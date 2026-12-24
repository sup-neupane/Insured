import { expect, test, type Browser, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";

// Needs a student with no application, and one account per campus office at the same campus:
// E2E_ROLL, E2E_ADMIN, E2E_WING, E2E_CHIEF, all with E2E_PASSWORD (already changed).
let pages = 0;
async function pdf(name: string) {
  const doc = await PDFDocument.create();
  doc.addPage([400 + ++pages, 500]).drawText(name, { x: 40, y: 440 });
  return { name, mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) };
}

async function login(browser: Browser, as: "student" | "staff", identifier: string): Promise<Page> {
  const context = await browser.newContext(as === "staff" ? { viewport: { width: 1280, height: 900 } } : {});
  const page = await context.newPage();
  await page.goto(`/login?as=${as}`);
  await page.locator('input[name="identifier"]').fill(identifier);
  await page.locator('input[name="password"]').fill(process.env.E2E_PASSWORD!);
  await page.locator('input[name="password"]').press("Enter");
  await page.waitForURL(/\/(student|admin\/.+)$/);
  return page;
}

async function submitLetter(page: Page) {
  await page.goto("/student/submit");
  await page.getByLabel("Completed FSU letter").setInputFiles(await pdf("fsu.pdf"));
  await expect(page.locator('input[name="letter"]')).toHaveCount(1);
  await page.getByLabel("Student ID card").setInputFiles(await pdf("id.pdf"));
  await expect(page.locator('input[name="idCard"]')).toHaveCount(1);
  await page.getByRole("button", { name: "Submit to Campus Admin" }).click();
  await expect(page.getByRole("heading", { name: "With Campus Admin" })).toBeVisible();
}

async function approve(page: Page, label: string, button: string) {
  await page.reload();
  await expect(page.locator("canvas").first()).toBeVisible();
  await page.getByLabel(label).setInputFiles(await pdf("scan.pdf"));
  await expect(page.getByRole("heading", { name: "Check the file before approving" })).toBeVisible();
  await expect(page.locator("form canvas")).toBeVisible();
  await page.getByRole("button", { name: button }).click();
  await expect(page.getByText("Approved. The student is notified.")).toBeVisible();
}

test("revision, resubmission and three approvals", async ({ browser }, info) => {
  test.setTimeout(120_000);
  const student = await login(browser, "student", process.env.E2E_ROLL!);
  const [admin, wing, chief] = await Promise.all(
    [process.env.E2E_ADMIN!, process.env.E2E_WING!, process.env.E2E_CHIEF!].map((name) => login(browser, "staff", name)),
  );

  await student.goto("/student/letter");
  await student.getByRole("button", { name: "Add text" }).first().click();
  await student.getByRole("textbox").last().fill("Wrong date");
  await student.getByRole("button", { name: "Save draft" }).click();
  await expect(student.getByText("Draft saved.")).toBeVisible();
  await submitLetter(student);

  await admin!.reload();
  await admin!.getByRole("button", { name: "Request revision" }).click();
  await expect(admin!.getByRole("button", { name: "Request revision" })).toBeDisabled();
  await admin!.getByLabel("Comment").fill("Please correct the date.");
  await admin!.getByRole("button", { name: "Request revision" }).click();
  await expect(admin!.getByText("Sent back. The student is notified.")).toBeVisible();
  await expect(admin!.getByRole("heading", { name: "Nothing waiting" })).toBeVisible();

  await student.goto("/student");
  await expect(student.getByText("Please correct the date.").first()).toBeVisible();
  await student.getByRole("link", { name: "Correct FSU letter" }).click();
  await expect(student.getByRole("textbox").last()).toHaveValue("Wrong date");
  await submitLetter(student);

  await admin!.reload();
  await admin!.getByLabel("Stamped FSU letter").setInputFiles(await pdf("scan.pdf"));
  await expect(admin!.locator("form canvas")).toBeVisible();
  await admin!.screenshot({ path: info.outputPath("confirm.png"), fullPage: true });
  await approve(admin!, "Stamped FSU letter", "Approve and send to Academic Wing");
  await approve(wing!, "Campus letter", "Approve and send to Campus Chief");
  await approve(chief!, "Signed campus letter", "Approve and send to student");
  await chief!.getByRole("link", { name: "Approved", exact: true }).click();
  await expect(chief!.getByRole("heading", { name: "Now at TU" })).toBeVisible();
  await expect(chief!.locator("canvas").first()).toBeVisible();
  await chief!.screenshot({ path: info.outputPath("chief.png"), fullPage: true });

  await student.goto("/student");
  await expect(student.getByRole("heading", { name: "Your signed campus letter is ready" })).toBeVisible();
  const pending = student.waitForEvent("download");
  await student.getByRole("link", { name: "Download signed letter" }).click();
  expect((await pending).suggestedFilename()).toBe("scan.pdf");
  await student.screenshot({ path: info.outputPath("student.png"), fullPage: true });

  await student.goto("/notifications");
  await student.getByRole("button", { name: "Mark all as read" }).click();
  await expect(student.getByRole("button", { name: "Mark all as read" })).toHaveCount(0);
});
