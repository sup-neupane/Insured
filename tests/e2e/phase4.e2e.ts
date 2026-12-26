import { expect, test, type Browser, type Page } from "@playwright/test";
import { approve, approveWithStamp, login, openQueue, pdf, submitLetter } from "./helpers";

// Needs a student with no application, one account per office and two hospitals:
// E2E_ROLL, E2E_ADMIN, E2E_WING, E2E_CHIEF, E2E_TU, E2E_HOSPITAL (at the hospital named
// E2E_HOSPITAL_NAME), all with E2E_PASSWORD (already changed).
// The second test starts a new application, so it needs the first one to have finished.
test.describe.configure({ mode: "serial" });

const hospitalName = process.env.E2E_HOSPITAL_NAME!;

async function everyone(browser: Browser) {
  const student = await login(browser, "student", process.env.E2E_ROLL!);
  const [admin, wing, chief, tu, hospital] = await Promise.all(
    ["E2E_ADMIN", "E2E_WING", "E2E_CHIEF", "E2E_TU", "E2E_HOSPITAL"]
      .map((name) => login(browser, "staff", process.env[name]!)),
  );
  return { student, admin: admin!, wing: wing!, chief: chief!, tu: tu!, hospital: hospital! };
}

async function campus({ admin, wing, chief }: { admin: Page; wing: Page; chief: Page }) {
  await approveWithStamp(admin);
  await approve(wing, "Campus letter", "Approve and send letter and ID card to Campus Chief");
  await approveWithStamp(chief);
}

/** Campus Chief's approval went to TU without the student. */
async function isWithTu(student: Page) {
  await student.goto("/student");
  await expect(student.getByRole("heading", { name: "With TU" })).toBeVisible();
  await expect(student.getByText("Wait for TU")).toBeVisible();
  await expect(student.getByRole("button", { name: "Submit to TU" })).toHaveCount(0);
}

async function refuse(page: Page, button: string, comment: string) {
  await openQueue(page);
  await page.getByRole("button", { name: button }).click();
  await page.getByLabel("Comment").fill(comment);
  await page.getByRole("button", { name: button }).click();
  await expect(page.getByText(/The student is notified/)).toBeVisible();
}

async function download(page: Page, link: string) {
  const pending = page.waitForEvent("download");
  await page.getByRole("link", { name: link }).click();
  expect((await pending).suggestedFilename()).toBe("scan.pdf");
}

test("all five stages with six roles", async ({ browser }, info) => {
  test.setTimeout(120_000);
  const people = await everyone(browser);
  const { student, tu, hospital } = people;
  await submitLetter(student);
  await campus(people);

  await isWithTu(student);
  await student.screenshot({ path: info.outputPath("student-tu.png"), fullPage: true });
  await tu.reload();
  for (const name of ["Signed campus letter", "Student ID card"])
    await expect(tu.getByRole("region", { name }).locator("canvas")).toBeVisible();
  for (const [link, file] of [["Download signed campus letter", "scan-stamped.pdf"], ["Download student ID card", "id.pdf"]] as const) {
    const pending = tu.waitForEvent("download");
    await tu.getByRole("link", { name: link }).click();
    expect((await pending).suggestedFilename()).toBe(file);
  }
  await tu.screenshot({ path: info.outputPath("tu.png"), fullPage: true });
  await approve(tu, "TU letter", "Approve and send to student");

  await student.goto("/student");
  await expect(student.getByRole("heading", { name: "Your TU letter is ready" })).toBeVisible();
  await download(student, "Download TU letter");
  await student.getByRole("link", { name: "Request medical tests" }).click();
  await student.getByRole("combobox", { name: /^Hospital/ }).selectOption({ label: hospitalName });
  await student.getByLabel("Medical test 1").fill("Blood sugar");
  await student.getByLabel("Doctor's slip (optional)").setInputFiles(await pdf("slip.pdf"));
  await student.getByRole("button", { name: "Add another test" }).click();
  await student.getByLabel("Medical test 2").fill("Chest X-ray");
  await student.screenshot({ path: info.outputPath("request.png"), fullPage: true });
  await student.getByRole("button", { name: "Send to hospital" }).click();
  await expect(student.getByText("Your request is sent to the hospital.")).toBeVisible();

  await hospital.reload();
  await expect(hospital.getByText("1. Blood sugar")).toBeVisible();
  await expect(hospital.getByText("2. Chest X-ray")).toBeVisible();
  // The doctor's slip and the TU letter.
  await expect(hospital.locator("canvas")).toHaveCount(2);
  await hospital.screenshot({ path: info.outputPath("hospital.png"), fullPage: true });
  await approve(hospital, "Approval slip", "Approve and send to student");

  await student.goto("/student");
  await expect(student.getByRole("heading", { name: "Completed" })).toBeVisible();
  await expect(student.getByText("5 of 5 stages done")).toBeVisible();
  await download(student, "Download approval slip");
  await student.screenshot({ path: info.outputPath("completed.png"), fullPage: true });
  await student.goto("/notifications");
  await expect(student.getByText("The approval slip is ready to download.").first()).toBeVisible();
});

test("a new application, with refusals at TU and Hospital", async ({ browser }, info) => {
  test.setTimeout(180_000);
  const people = await everyone(browser);
  const { student, wing, chief, tu, hospital } = people;
  await submitLetter(student);
  await campus(people);

  // TU: a revision, a rejection, then a faulty letter.
  await isWithTu(student);
  for (const [button, comment] of [["Request revision", "Is this you?"], ["Reject", "Not this year."]] as const) {
    await refuse(tu, button, comment);
    await student.goto("/student");
    await expect(student.getByText(comment).first()).toBeVisible();
    await student.getByLabel("Your reply").fill("Checked with the campus.");
    await student.getByRole("button", { name: "Submit again" }).click();
    await expect(student.getByText("Your application is submitted again.")).toBeVisible();
  }
  await refuse(tu, "Return to Academic Wing", "The name is wrong.");
  await student.goto("/student");
  await expect(student.getByRole("heading", { name: "With Academic Wing" })).toBeVisible();
  await approve(wing, "Campus letter", "Approve and send letter and ID card to Campus Chief");
  await approve(chief, "Signed campus letter", "Approve and send letter and ID card to TU");
  await isWithTu(student);
  await approve(tu, "TU letter", "Approve and send to student");

  // Hospital: a revision and a rejection. The slip is kept from one request to the next.
  await student.goto("/student/request");
  await student.getByRole("combobox", { name: /^Hospital/ }).selectOption({ label: hospitalName });
  await student.getByLabel("Medical test 1").fill("Blood tset");
  await student.getByLabel("Doctor's slip (optional)").setInputFiles(await pdf("slip.pdf"));
  await student.getByRole("button", { name: "Send to hospital" }).click();
  await expect(student.getByText("Your request is sent to the hospital.")).toBeVisible();
  for (const [button, comment] of [["Request revision", "Which test?"], ["Reject", "Not covered."]] as const) {
    await refuse(hospital, button, comment);
    await student.goto("/student");
    await expect(student.getByText(comment).first()).toBeVisible();
    await student.getByRole("link", { name: "Correct medical tests" }).click();
    await expect(student.getByText("slip.pdf")).toBeVisible();
    await student.getByLabel("Medical test 1").fill("Blood test");
    await student.getByLabel("Your reply (optional)").fill("Corrected.");
    await student.screenshot({ path: info.outputPath("correct.png"), fullPage: true });
    await student.getByRole("button", { name: "Send to hospital" }).click();
    await expect(student.getByText("Your request is sent to the hospital.")).toBeVisible();
  }
  await hospital.reload();
  await expect(hospital.getByText("1. Blood test")).toBeVisible();
  await approve(hospital, "Approval slip", "Approve and send to student");

  // The first application is still there.
  await student.goto("/student");
  await student.locator('section a.item[href^="/student?id="]').last().click();
  await expect(student.getByText("2. Chest X-ray")).toBeVisible();
  await download(student, "Download approval slip");
  await student.screenshot({ path: info.outputPath("earlier.png"), fullPage: true });
});
