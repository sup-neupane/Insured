import { z } from "zod";
import { PAD } from "./letter-layout";

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_PAGES = 10;
export const UPLOAD_KINDS = ["FSU_LETTER", "STUDENT_ID"] as const;
export type UploadKind = (typeof UPLOAD_KINDS)[number];

const point = z.tuple([z.number().min(0).max(PAD.width), z.number().min(0).max(PAD.height)]);
export const MAX_STROKES = 60;
export const MAX_STROKE_POINTS = 1000;

/** What the student fills in on the FSU letter. A saved draft may be incomplete. */
export const letterFieldsSchema = z.object({
  /** Bikram Sambat, in Nepali or English digits. */
  year: z.string().max(4),
  month: z.string().max(2),
  day: z.string().max(2),
  reason: z.string().max(400),
  name: z.string().max(80),
  signature: z.array(z.array(point).min(1).max(MAX_STROKE_POINTS)).max(MAX_STROKES),
});
export type LetterFields = z.infer<typeof letterFieldsSchema>;
export const EMPTY_LETTER: LetterFields = { year: "", month: "", day: "", reason: "", name: "", signature: [] };

const NEPALI_DIGITS = "०१२३४५६७८९";
export const toNepaliDigits = (text: string) => text.replace(/[0-9]/g, (digit) => NEPALI_DIGITS[Number(digit)]!);
const toNumber = (text: string) => {
  const digits = text.trim().replace(/[०-९]/g, (digit) => String(NEPALI_DIGITS.indexOf(digit)));
  return /^[0-9]+$/.test(digits) ? Number(digits) : NaN;
};
const within = (text: string, min: number, max: number) => toNumber(text) >= min && toNumber(text) <= max;

/** Whether the parts form a date in Bikram Sambat. */
export const isDate = ({ year, month, day }: Pick<LetterFields, "year" | "month" | "day">) =>
  within(year, 2080, 2099) && within(month, 1, 12) && within(day, 1, 32);

/** The date as printed. Without one it looks like the empty form. */
export function letterDate({ year, month, day }: Pick<LetterFields, "year" | "month" | "day">) {
  const part = (text: string) => (text.trim() ? toNepaliDigits(text.trim()).padStart(2, "०") : "  ");
  return `${toNepaliDigits(year.trim()) || "२०८ "}/${part(month)}/${part(day)}`;
}

/** What is still missing before the letter can be downloaded. */
export function letterErrors(fields: LetterFields) {
  const errors: Partial<Record<"date" | "reason" | "name" | "signature", string>> = {};
  if (!isDate(fields))
    errors.date = "Enter the date in Bikram Sambat, for example 2083 / 9 / 11.";
  if (!fields.reason.trim()) errors.reason = "Enter your reason.";
  if (!fields.name.trim()) errors.name = "Enter your name.";
  if (fields.signature.length === 0) errors.signature = "Sign in the box.";
  return errors;
}

/** PDF points on the page as displayed, from its top-left. The height follows the stamp image. A PDF page has at most 14400 points. */
export const stampPlacementSchema = z.object({
  page: z.number().int().min(0).max(MAX_PAGES - 1),
  x: z.number().min(0).max(14_400),
  y: z.number().min(0).max(14_400),
  w: z.number().min(1).max(14_400),
});
export type StampPlacement = z.infer<typeof stampPlacementSchema>;
