import { describe, expect, test } from "bun:test";
import { PDFDocument } from "pdf-lib";
import {
  campusBody, initialValues, OFFICE_FORM, OFFICE_FORMS, officeErrors, officeForm, printedDate, tuBody, type OfficeForm,
} from "@/lib/office-forms";
import { CAMPUS_LETTER, OPD_TICKET, TU_LETTER } from "@/lib/office-layout";

const student = { fullName: "Sita Thapa", rollNumber: "080BCT001", campus: "Pulchowk Campus" };

describe("who gets a form", () => {
  test("Pulchowk's Academic Wing, TU, and T.U. Teaching Hospital", () => {
    expect(officeForm("ACADEMIC_WING", { campus: "Pulchowk Campus" })).toBe("CAMPUS");
    expect(officeForm("TU", { campus: "Thapathali Campus" })).toBe("TU");
    for (const hospital of ["T.U. Teaching Hospital", "TU Teaching Hospital", "Tribhuvan University Teaching Hospital, Maharajgunj"])
      expect(officeForm("HOSPITAL", { campus: null, hospital })).toBe("OPD");
  });
  test("nobody fills in another institution's letterhead", () => {
    expect(officeForm("ACADEMIC_WING", { campus: "Thapathali Campus" })).toBeNull();
    for (const hospital of ["KIST Teaching Hospital", "Bir Hospital", undefined])
      expect(officeForm("HOSPITAL", { campus: "Pulchowk Campus", hospital })).toBeNull();
    expect(officeForm("COLLEGE_ADMIN", { campus: "Pulchowk Campus" })).toBeNull();
    expect(officeForm("CAMPUS_CHIEF", { campus: "Pulchowk Campus" })).toBeNull();
  });
});

describe("what is known already", () => {
  test("the roll number gives the batch and the programme", () => {
    const { text } = initialValues("CAMPUS", student, []);
    expect(text).toMatchObject({ name: "Sita Thapa", roll: "080/BCT/001", batch: "२०८०", program: "कम्प्युटर इन्जिनियरिङ्ग", gender: "" });
  });
  test("an unusual roll number is kept as it is", () => {
    expect(initialValues("TU", { ...student, rollNumber: "X-9" }, []).text.roll).toBe("X-9");
  });
  test("the requested tests become the advice", () => {
    expect(initialValues("OPD", student, ["CBC", "ESR"]).text.advice).toBe("- CBC\n- ESR");
  });
});

test("dates are printed in Nepali digits, and only real ones", () => {
  for (const text of ["2083/9/11", " २०८३-०९-११ ", "2083.9.11"]) expect(printedDate(text)).toBe("२०८३/०९/११");
  for (const text of ["", "2083/9", "2083/13/1", "2026/12/26", "2083/9/11/2"]) expect(printedDate(text)).toBeNull();
});

const complete = (form: OfficeForm) => {
  const values = initialValues(form, student, ["CBC"]);
  for (const { name, type, options, optional } of OFFICE_FORM[form].fields)
    if (!optional) values.text[name] ||= type === "date" ? "2083/9/11" : options?.[0]![0] ?? "क";
  return { ...values, signature: [[[1, 1]]] as [number, number][][] };
};

test.each([...OFFICE_FORMS])("%s: a complete form has no errors, and each required field is needed", (form) => {
  const values = complete(form);
  expect(officeErrors(form, values)).toEqual({});
  for (const { name, optional } of OFFICE_FORM[form].fields)
    expect(Object.keys(officeErrors(form, { ...values, text: { ...values.text, [name]: " " } }))).toEqual(optional ? [] : [name]);
  expect("signature" in officeErrors(form, { ...values, signature: [] })).toBe(form !== "CAMPUS");
});

test("the letters say what was filled in, and leave dots for what was not", () => {
  const campus = campusBody(complete("CAMPUS").text);
  expect(campus).toContain("क्या.रोल.नं. 080/BCT/001 का छात्र Sita Thapa उपचारको");
  expect(campus).not.toContain("....");
  const tu = tuBody(complete("TU").text);
  expect(tu).toContain("पुल्चोक क्याम्पसको मिति २०८३/०९/११ को पत्रानुसार");
  expect(tu).toContain("९०%");
  expect(tu).not.toContain("....");
  for (const body of [campusBody({}), tuBody({})]) {
    expect(body).toContain("....");
    expect(body).not.toContain("undefined");
  }
});

test.each([
  ["campus_letter", 1, CAMPUS_LETTER.page], ["tu_letter", 1, TU_LETTER.page], ["opd_ticket", 2, OPD_TICKET.page],
] as const)("the %s template has its pages and size", async (name, count, size) => {
  const pdf = await PDFDocument.load(await Bun.file(`assets/${name}_template.pdf`).arrayBuffer());
  expect(pdf.getPageCount()).toBe(count);
  for (const page of pdf.getPages()) {
    expect(Math.abs(page.getWidth() - size.width)).toBeLessThan(1);
    expect(Math.abs(page.getHeight() - size.height)).toBeLessThan(1);
  }
});
