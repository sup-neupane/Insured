import { PDFDocument } from "pdf-lib";
import { letterDate, type LetterFields } from "@/lib/letter";
import { bodyLine, LETTER, MAX_REASON_LINES, OPENING_LINES, wrap } from "@/lib/letter-layout";
import { drawDots, drawSignature, drawText, LetterError, loadFonts, measure, tidy } from "./draw";

const { page: SHEET, left: LEFT, right: RIGHT } = LETTER;
const WIDTH = RIGHT - LEFT;

/** The finished letter. Blanks that are not filled in yet look like the printed form. */
export async function buildLetter(template: Uint8Array, fields: LetterFields) {
  const [name, reason] = [tidy(fields.name), tidy(fields.reason)];
  const date = letterDate(fields);
  await loadFonts(`${name}${reason}${date}`);

  const lines = wrap(reason, WIDTH, (text) => measure(text));
  if (lines.length > MAX_REASON_LINES)
    throw new LetterError(`The reason is too long. It must fit on ${MAX_REASON_LINES} lines.`);

  const pdf = await PDFDocument.create();
  pdf.setTitle("FSU letter");
  const page = pdf.addPage([SHEET.width, SHEET.height]);
  const layers = await pdf.embedPdf(template, [0, 1, 2]);
  const extra = Math.max(lines.length - 1, 0) * LETTER.linePitch;
  layers.forEach((layer, i) =>
    page.drawPage(layer, { x: 0, y: SHEET.height - layer.height - (i === 1 ? extra : 0) }));

  await drawText(pdf, page, { text: date, x: LETTER.date.x, y: LETTER.date.y, w: RIGHT - LETTER.date.x });

  if (lines.length === 0) drawDots(page, LEFT, bodyLine(OPENING_LINES) + 4);
  for (const [i, text] of lines.entries())
    await drawText(pdf, page, {
      text, x: LEFT, y: bodyLine(OPENING_LINES + i), w: WIDTH, align: i < lines.length - 1 ? "justify" : undefined,
    });

  drawDots(page, LETTER.signature.x, LETTER.signature.dotsY);
  await drawSignature(pdf, page, fields.signature, LETTER.signature);

  if (name) {
    // A very long name gets smaller instead of running off the page.
    const size = LETTER.size * Math.min(1, WIDTH / measure(name));
    await drawText(pdf, page, { text: name, x: LEFT, y: LETTER.name.y, w: WIDTH, align: "right", size });
  } else drawDots(page, LETTER.name.dotsX, LETTER.name.dotsY);

  return pdf.save();
}
