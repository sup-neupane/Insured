import { describe, expect, test } from "bun:test";
import { PDFDocument } from "pdf-lib";
import { EMPTY_LETTER, MAX_SIGNATURE_CHARS, letterDate, letterErrors, letterFieldsSchema, type LetterFields } from "@/lib/letter";
import { LETTER, wrap } from "@/lib/letter-layout";

const filled: LetterFields = {
  year: "2083", month: "9", day: "११", reason: "दुर्घटनाले मेरो जीवन", name: "राम", signature: "data:image/png;base64,iVBORw0KGgo=",
};

test("the date is printed in Nepali digits, and a blank one looks like the empty form", () => {
  expect(letterDate(filled)).toBe("२०८३/०९/११");
  expect(letterDate(EMPTY_LETTER)).toBe("२०८ /  /  ");
});

describe("what is missing", () => {
  test("a filled letter has no errors, an empty one has all", () => {
    expect(letterErrors(filled)).toEqual({});
    expect(Object.keys(letterErrors(EMPTY_LETTER)).sort()).toEqual(["date", "name", "reason", "signature"]);
  });
  test.each([
    { year: "2026" }, { year: "208" }, { month: "0" }, { month: "13" }, { month: "" }, { day: "33" }, { day: "1a" },
  ])("%j is not a date", (part) => {
    expect(letterErrors({ ...filled, ...part }).date).toBeDefined();
  });
  test("spaces are not an answer", () => {
    expect(Object.keys(letterErrors({ ...filled, name: "  ", reason: "\n" })).sort()).toEqual(["name", "reason"]);
  });
});

test("a draft may be incomplete but not oversized, and its signature is a PNG", () => {
  const valid = (patch: object) => letterFieldsSchema.safeParse({ ...filled, ...patch }).success;
  expect(letterFieldsSchema.safeParse(EMPTY_LETTER).success).toBe(true);
  expect(valid({ reason: "क".repeat(401) })).toBe(false);
  for (const signature of [
    "https://example.com/a.png", "data:image/svg+xml;base64,AAAA", 'data:image/png;base64,AA"onload', [[[1, 1]]],
    `data:image/png;base64,${"A".repeat(MAX_SIGNATURE_CHARS)}`,
  ]) expect(valid({ signature })).toBe(false);
});

describe("wrapping", () => {
  const measure = (text: string) => [...new Intl.Segmenter("ne").segment(text)].length;
  test("breaks at spaces and loses nothing", () => {
    expect(wrap("aa bb  cc\ndd", 5, measure)).toEqual(["aa bb", "cc dd"]);
    expect(wrap("  ", 5, measure)).toEqual([]);
  });
  test("a long word breaks only between whole letters", () => {
    const lines = wrap("a किकिकिकि", 3, measure);
    expect(lines.slice(1).join("")).toBe("किकिकिकि");
    for (const line of lines.slice(1)) expect(line.startsWith("क")).toBe(true);
  });
});

test("the template has the three A4 layers the browser puts together", async () => {
  const pdf = await PDFDocument.load(await Bun.file("assets/fsu_letter_template.pdf").arrayBuffer());
  expect(pdf.getPageCount()).toBe(3);
  for (const page of pdf.getPages()) {
    expect(Math.abs(page.getWidth() - LETTER.page.width)).toBeLessThan(1);
    expect(Math.abs(page.getHeight() - LETTER.page.height)).toBeLessThan(1);
  }
});
