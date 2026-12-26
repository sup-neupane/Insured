import { expect, test, type Page } from "@playwright/test";
import { approveWithStamp, login, openQueue, submitLetter } from "./helpers";

// Needs a student with no application at Pulchowk Campus, one account per office, and a hospital
// whose name starts with "T.U. Teaching Hospital": E2E_ROLL, E2E_ADMIN, E2E_WING, E2E_CHIEF,
// E2E_TU, E2E_HOSPITAL, E2E_HOSPITAL_NAME, all with E2E_PASSWORD (already changed).

async function sign(page: Page) {
  const pad = page.getByRole("img", { name: "Signature" });
  await pad.scrollIntoViewIfNeeded();
  const box = (await pad.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.6);
  await page.mouse.down();
  for (let i = 1; i <= 20; i++)
    await page.mouse.move(box.x + box.width * (0.2 + i * 0.03), box.y + box.height * (0.5 + 0.3 * Math.sin(i)));
  await page.mouse.up();
}

/** Opens the form, fills it in and approves with it. */
async function fillIn(page: Page, paper: string, fields: Record<string, string>, choices: Record<string, string>, shot: string) {
  await openQueue(page);
  await page.getByRole("button", { name: `Fill in the ${paper}` }).click();
  const preview = page.getByRole("img", { name: "Preview of the letter" });
  await expect(preview.locator("canvas").first()).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Fill in the marked fields first.")).toBeVisible();

  for (const [label, value] of Object.entries(fields)) await page.getByLabel(label, { exact: true }).fill(value);
  for (const [label, value] of Object.entries(choices)) await page.getByLabel(label, { exact: true }).selectOption({ label: value });
  if (paper !== "campus letter") await sign(page);
  await page.waitForTimeout(1500); // the preview follows with a delay
  await page.screenshot({ path: `${shot}-form.png`, fullPage: true });
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Check the file before approving" })).toBeVisible();

  // Going back keeps what was filled in.
  await page.getByRole("button", { name: "Back to the form" }).click();
  for (const [label, value] of Object.entries(fields)) await expect(page.getByLabel(label, { exact: true })).toHaveValue(value);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.locator("form canvas").first()).toBeVisible();
  await page.getByRole("button", { name: /^Approve and send/ }).click();
  await expect(page.getByText("Approved. The student is notified.")).toBeVisible();
}

async function save(page: Page, link: string, path: string) {
  const pending = page.waitForEvent("download");
  await page.getByRole("link", { name: link }).click();
  const file = await pending;
  await file.saveAs(path);
  return file.suggestedFilename();
}

test("the offices fill in the campus letter, the TU letter and the OPD ticket", async ({ browser }, info) => {
  test.setTimeout(120_000);
  const at = (name: string) => info.outputPath(name);
  const student = await login(browser, "student", process.env.E2E_ROLL!);
  const [admin, wing, chief, tu, hospital] = (await Promise.all(
    ["E2E_ADMIN", "E2E_WING", "E2E_CHIEF", "E2E_TU", "E2E_HOSPITAL"].map((name) => login(browser, "staff", process.env[name]!)),
  )) as [Page, Page, Page, Page, Page];
  await submitLetter(student);
  await approveWithStamp(admin);

  await fillIn(wing, "campus letter", {
    "Reference number (च.नं.)": "12/083/84", "Date (B.S.)": "2083/9/11", "Student's name": "सीता थापा",
    "Name of the Campus Chief": "डा. राम थापा",
  }, { "Student is": "छात्रा", Year: "चौथो", Part: "प्रथम" }, at("campus"));
  await approveWithStamp(chief);
  await student.goto("/student");
  await save(student, "Download signed letter", at("campus.pdf"));

  await fillIn(tu, "TU letter", {
    "Reference number (पत्र संख्या)": "45/083/084", "Date (B.S.)": "2083/9/12", "Date of the campus letter (B.S.)": "2083/9/11",
    "Student's name": "सीता थापा", "Name of the director": "डा. हरि थापा",
  }, { "Year or semester": "चौथो" }, at("tu"));
  await student.goto("/student");
  expect(await save(student, "Download TU letter", at("tu.pdf"))).toBe("tu_letter.pdf");

  await student.goto("/student/request");
  await student.getByRole("combobox", { name: /^Hospital/ }).selectOption({ label: process.env.E2E_HOSPITAL_NAME! });
  await student.getByLabel("Medical test 1").fill("CBC, ESR");
  await student.getByRole("button", { name: "Send to hospital" }).click();
  await expect(student.getByText("Your request is sent to the hospital.")).toBeVisible();
  await openQueue(hospital);
  await hospital.getByRole("button", { name: "Fill in the OPD ticket" }).click();
  await expect(hospital.getByLabel("Advice", { exact: true })).toHaveValue("- CBC, ESR");
  await fillIn(hospital, "OPD ticket", {
    "Ticket number (optional)": "123456", "Hospital number": "700001", "Patient's name": "Sita Thapa",
    "Age / sex (optional)": "21 Y / F", "Address (optional)": "Lalitpur", Department: "SKIN OPD", "Room number (optional)": "E-32",
    "Queue number (optional)": "13", "Charges (Rs.) (optional)": "100.00", "Registration date (B.S.)": "2083/9/13",
    "Drug allergy (optional)": "None", "Unit and doctors (optional)": "चर्मरोग विभाग\nयुनिट १", "Doctor's name": "Dr. Gita Thapa",
    "Referred to department (optional)": "Dental",
  }, { "Referral is (optional)": "Routine" }, at("opd"));
  await student.goto("/student");
  await expect(student.getByRole("heading", { name: "Completed" })).toBeVisible();
  expect(await save(student, "Download approval slip", at("opd.pdf"))).toBe("opd_ticket.pdf");
});
