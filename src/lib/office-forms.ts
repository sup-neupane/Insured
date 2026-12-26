import type { Stage } from "./domain";
import { isDate, letterDate, toNepaliDigits } from "./letter";
import type { Stroke } from "./letter-layout";
import { REVIEWS } from "./review";

/** The letters that offices fill in on screen instead of printing, signing and scanning them. */
export const OFFICE_FORMS = ["CAMPUS", "TU", "OPD"] as const;
export type OfficeForm = (typeof OFFICE_FORMS)[number];

export type OfficeField = {
  name: string;
  label: string;
  type?: "date" | "lines" | "select";
  /** Value and label. */
  options?: readonly (readonly [string, string])[];
  max?: number;
  optional?: boolean;
  placeholder?: string;
  hint?: string;
};
export type OfficeValues = { text: Record<string, string>; signature: Stroke[] };

type FormConfig = { fileName: string; fields: readonly OfficeField[]; signature?: string };

const same = (...options: string[]) => options.map((option) => [option, option] as const);
const YEARS = same("पहिलो", "दोस्रो", "तेस्रो", "चौथो", "पाँचौं");
const DATE = { type: "date", max: 10, placeholder: "2083/9/11" } as const;

export const OFFICE_FORM: Record<OfficeForm, FormConfig> = {
  CAMPUS: {
    fileName: "campus_letter.pdf",
    fields: [
      { name: "ref", label: "Reference number (च.नं.)", max: 30, placeholder: "12/083/84" },
      { name: "date", label: "Date (B.S.)", ...DATE },
      { name: "name", label: "Student's name", max: 80, hint: "Write it in Nepali, as the letter is." },
      { name: "gender", label: "Student is", type: "select", options: [["का छात्र", "छात्र"], ["की छात्रा", "छात्रा"]] },
      { name: "roll", label: "Campus roll number", max: 20 },
      { name: "batch", label: "Admission year (B.S.)", max: 4 },
      { name: "program", label: "Programme", max: 60, placeholder: "कम्प्युटर इन्जिनियरिङ्ग" },
      { name: "year", label: "Year", type: "select", options: YEARS },
      { name: "part", label: "Part", type: "select", options: same("प्रथम", "द्वितीय") },
      { name: "signer", label: "Name of the Campus Chief", max: 60 },
      { name: "signerTitle", label: "Title", max: 60 },
    ],
  },
  TU: {
    fileName: "tu_letter.pdf",
    signature: "Director's signature",
    fields: [
      { name: "ref", label: "Reference number (पत्र संख्या)", max: 30, placeholder: "12/083/084" },
      { name: "date", label: "Date (B.S.)", ...DATE },
      { name: "campus", label: "Campus", max: 60, placeholder: "पुल्चोक" },
      { name: "campusDate", label: "Date of the campus letter (B.S.)", ...DATE },
      { name: "name", label: "Student's name", max: 80, hint: "Write it in Nepali, as the letter is." },
      { name: "roll", label: "Roll number", max: 20 },
      { name: "level", label: "Level", max: 30 },
      { name: "year", label: "Year or semester", type: "select", options: [...YEARS, ...same("छैटौं", "सातौं", "आठौं")] },
      { name: "signer", label: "Name of the director", max: 60 },
      { name: "signerTitle", label: "Title", max: 60 },
    ],
  },
  OPD: {
    fileName: "opd_ticket.pdf",
    signature: "Doctor's signature",
    fields: [
      { name: "ticketNo", label: "Ticket number", max: 12, optional: true },
      { name: "hospitalNo", label: "Hospital number", max: 20 },
      { name: "name", label: "Patient's name", max: 80 },
      { name: "ageSex", label: "Age / sex", max: 20, optional: true, placeholder: "21 Y / F" },
      { name: "address", label: "Address", max: 60, optional: true },
      { name: "department", label: "Department", max: 40, placeholder: "SKIN OPD" },
      { name: "room", label: "Room number", max: 10, optional: true },
      { name: "queue", label: "Queue number", max: 10, optional: true },
      { name: "charges", label: "Charges (Rs.)", max: 12, optional: true },
      { name: "date", label: "Registration date (B.S.)", ...DATE },
      { name: "allergy", label: "Drug allergy", max: 60, optional: true },
      { name: "notes", label: "Unit and doctors", type: "lines", max: 400, optional: true },
      { name: "advice", label: "Advice", type: "lines", max: 1000, hint: "Starts with the tests the student asked for." },
      { name: "plan", label: "Rx / advice / plan", type: "lines", max: 400, optional: true },
      { name: "referDept", label: "Referred to department", max: 40, optional: true },
      { name: "urgency", label: "Referral is", type: "select", optional: true, options: [["ROUTINE", "Routine"], ["URGENT", "Urgent"]] },
      { name: "doctor", label: "Doctor's name", max: 60 },
    ],
  },
};

export const isPulchowk = (campus: string | null) => /pulchowk/i.test(campus ?? "");

/**
 * The form an office may use for one application. The printed letterheads belong to Pulchowk
 * Campus and to T.U. Teaching Hospital, so other campuses and hospitals upload their own papers.
 */
export function officeForm(stage: Stage, { campus, hospital }: { campus: string | null; hospital?: string }): OfficeForm | null {
  const form = REVIEWS[stage].form ?? null;
  if (form === "CAMPUS" && !isPulchowk(campus)) return null;
  if (form === "OPD" && !/^(t\.?\s?u\.?|tribhuvan university) teaching hospital\b/i.test(hospital?.trim() ?? "")) return null;
  return form;
}

const PROGRAMS: Record<string, string> = {
  BCT: "कम्प्युटर इन्जिनियरिङ्ग", BCE: "सिभिल इन्जिनियरिङ्ग", BEL: "इलेक्ट्रिकल इन्जिनियरिङ्ग", BME: "मेकानिकल इन्जिनियरिङ्ग",
};

/** What is known already. Everything can be changed. */
export function initialValues(
  form: OfficeForm, student: { fullName: string; rollNumber: string | null; campus: string | null }, tests: string[],
): OfficeValues {
  const roll = student.rollNumber ?? "";
  const [, batch, program, number] = /^(\d{3})([A-Z]+)(\d+)$/.exec(roll) ?? [];
  const known: Record<OfficeForm, Record<string, string>> = {
    CAMPUS: {
      batch: batch ? toNepaliDigits(`2${batch}`) : "", program: PROGRAMS[program ?? ""] ?? "", signerTitle: "क्याम्पस प्रमुख",
    },
    TU: {
      campus: isPulchowk(student.campus) ? "पुल्चोक" : "", level: "स्नातक", signerTitle: "निर्देशक",
    },
    OPD: { advice: tests.map((test) => `- ${test}`).join("\n") },
  };
  const text = Object.fromEntries(OFFICE_FORM[form].fields.map(({ name }) => [name, ""]));
  const shared = { name: student.fullName, ...("roll" in text && { roll: number ? `${batch}/${program}/${number}` : roll }) };
  return { text: { ...text, ...shared, ...known[form] }, signature: [] };
}

/** A date such as 2083/9/11 as printed, or null. */
export function printedDate(text: string): string | null {
  const [year, month, day, ...rest] = text.trim().split(/\s*[/.-]\s*/);
  if (!year || !month || !day || rest.length) return null;
  const date = { year, month, day };
  return isDate(date) ? letterDate(date) : null;
}

/** What is still missing, by field name; the signature is `signature`. */
export function officeErrors(form: OfficeForm, { text, signature }: OfficeValues) {
  const errors: Record<string, string> = {};
  for (const { name, label, type, optional } of OFFICE_FORM[form].fields) {
    const value = text[name]?.trim() ?? "";
    if (!value) {
      if (!optional) errors[name] = type === "select" ? "Choose one." : `Enter: ${label}.`;
    } else if (type === "date" && !printedDate(value))
      errors[name] = "Enter the date in Bikram Sambat, for example 2083/9/11.";
  }
  if (OFFICE_FORM[form].signature && signature.length === 0) errors.signature = "Sign in the box.";
  return errors;
}

/** A blank on the paper stays a row of dots. */
const blank = (value: string | null | undefined) => value?.trim() || "..............";

export function campusBody(text: Record<string, string>) {
  return `यस क्याम्पसको ${blank(toNepaliDigits(text.batch ?? ""))} भर्ना समूह ${blank(text.program)} कार्यक्रमअन्तर्गत ${blank(text.year)} वर्ष `
    + `${blank(text.part)} खण्डमा अध्ययनरत क्या.रोल.नं. ${blank(text.roll)} ${text.gender || "का छात्र / की छात्रा"} ${blank(text.name)} `
    + "उपचारको सिलसिलामा त्रि.वि. शिक्षण अस्पताल, महाराजगञ्जमा जानुपर्ने भएकोले त्रि.वि. नियमानुसार विद्यार्थीहरूले पाउने "
    + "सुविधाका लागि सिफारिस गरिदिनुहुन अनुरोध गर्दछु ।";
}

export function tuBody(text: Record<string, string>) {
  return `उपरोक्त विषयमा ${blank(text.campus)} क्याम्पसको मिति ${blank(printedDate(text.campusDate ?? ""))} को पत्रानुसार त्यस `
    + `क्याम्पसको ${blank(text.level)} तह ${blank(text.year)} वर्ष/सेमेस्टरमा अध्ययनरत रोल नं. ${blank(text.roll)} का विद्यार्थी `
    + `श्री ${blank(text.name)} लाई त्रि.वि. नियमानुसार स्वास्थ्योपचारसेवा को सहुलियत (औषधी वाहेक) ९०% उपलव्ध गराई सहयोग `
    + "गरिदिनुहुन अनुरोध गर्दछु ।";
}
