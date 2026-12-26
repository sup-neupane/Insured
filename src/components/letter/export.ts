import { LineCapStyle, PDFDocument, rgb, type PDFPage } from "pdf-lib";
import { letterDate, type LetterFields } from "@/lib/letter";
import {
  bodyLine, fitSignature, LETTER, MAX_REASON_LINES, OPENING_LINES, strokePath, wrap,
} from "@/lib/letter-layout";

const PX_PER_PT = 8; // 576 dpi
const MARGIN = 4; // points; room for matras and overhangs
const FONT = "Deva, DevaLatin, sans-serif";
const INK = rgb(0x11 / 255, 0x14 / 255, 0x0f / 255);
const { page: SHEET, left: LEFT, right: RIGHT } = LETTER;
const WIDTH = RIGHT - LEFT;

/** Its message may be shown to the student. */
export class LetterError extends Error {}

function context(size: number) {
  const ctx = document.createElement("canvas").getContext("2d")!;
  ctx.font = `${size * PX_PER_PT}px ${FONT}`;
  return ctx;
}
const measure = (text: string) => context(LETTER.size).measureText(text).width / PX_PER_PT;

type Text = { text: string; x: number; y: number; w: number; align?: "right" | "justify"; size?: number };

/** One line as a PNG, because pdf-lib cannot shape Devanagari and the browser can. */
async function drawText(pdf: PDFDocument, page: PDFPage, { text, x, y, w, align, size = LETTER.size }: Text) {
  const ctx = context(size);
  const { canvas, font } = ctx;
  const height = size * 2.4;
  canvas.width = Math.ceil((w + MARGIN * 2) * PX_PER_PT);
  canvas.height = Math.ceil(height * PX_PER_PT);
  ctx.font = font; // resizing a canvas resets it
  ctx.fillStyle = LETTER.color;
  // The same middle of the line as in the template, which CSS laid out.
  const metrics = ctx.measureText("क");
  const baseline = canvas.height / 2 + (metrics.fontBoundingBoxAscent - metrics.fontBoundingBoxDescent) / 2;
  const start = MARGIN * PX_PER_PT;
  const free = w * PX_PER_PT;
  if (align === "justify") {
    const words = text.split(" ");
    const widths = words.map((word) => ctx.measureText(word).width);
    const gap = (free - widths.reduce((sum, width) => sum + width, 0)) / Math.max(words.length - 1, 1);
    let at = start;
    words.forEach((word, i) => {
      ctx.fillText(word, at, baseline);
      at += widths[i]! + gap;
    });
  } else {
    ctx.fillText(text, align === "right" ? start + free - ctx.measureText(text).width : start, baseline);
  }
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Export failed"))), "image/png"),
  );
  const image = await pdf.embedPng(await blob.arrayBuffer());
  const drawn = { width: canvas.width / PX_PER_PT, height: canvas.height / PX_PER_PT };
  page.drawImage(image, { x: x - MARGIN, y: SHEET.height - y - drawn.height / 2, ...drawn });
}

/** The dotted line of a blank, up to the right margin. */
function drawDots(page: PDFPage, x: number, y: number) {
  const at = SHEET.height - y;
  page.drawLine({
    start: { x, y: at }, end: { x: RIGHT, y: at }, thickness: 1.6, color: INK,
    dashArray: [0, 3.4], lineCap: LineCapStyle.Round,
  });
}

/** The finished letter. Blanks that are not filled in yet look like the printed form. */
export async function buildLetter(template: Uint8Array, fields: LetterFields) {
  const [name, reason] = [fields.name, fields.reason].map((text) => text.normalize("NFC").replace(/\s+/g, " ").trim()) as [string, string];
  const date = letterDate(fields);
  await Promise.all(["Deva", "DevaLatin"].map((font) => document.fonts.load(`16px ${font}`, `क${name}${reason}${date}`)));

  const lines = wrap(reason, WIDTH, measure);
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
  if (fields.signature.length > 0)
    for (const stroke of fitSignature(fields.signature, LETTER.signature))
      page.drawSvgPath(strokePath(stroke), {
        x: 0, y: SHEET.height, borderColor: INK, borderWidth: 1.1, borderLineCap: LineCapStyle.Round,
      });

  if (name) {
    // A very long name gets smaller instead of running off the page.
    const size = LETTER.size * Math.min(1, WIDTH / measure(name));
    await drawText(pdf, page, { text: name, x: LEFT, y: LETTER.name.y, w: WIDTH, align: "right", size });
  } else drawDots(page, LETTER.name.dotsX, LETTER.name.dotsY);

  return pdf.save();
}
