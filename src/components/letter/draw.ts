import { LineCapStyle, rgb, type PDFDocument, type PDFPage } from "pdf-lib";
import { LETTER } from "@/lib/letter-layout";

/** Drawing on a letter in the browser. Positions are points from the top left; `y` is the middle of a line. */

const PX_PER_PT = 8; // 576 dpi
const MARGIN = 4; // points; room for matras and overhangs
const FONT = "Deva, DevaLatin, sans-serif";
const INK = rgb(0x11 / 255, 0x14 / 255, 0x0f / 255);

/** Its message may be shown to the person who fills in the letter. */
export class LetterError extends Error {}

/** Loads the fonts for every character of `text`. Call it before measuring. */
export const loadFonts = (text: string) =>
  Promise.all(["Deva", "DevaLatin"].map((font) => document.fonts.load(`16px ${font}`, `क${text}`)));

export const tidy = (text: string) => text.normalize("NFC").replace(/\s+/g, " ").trim();

function context(size: number) {
  const ctx = document.createElement("canvas").getContext("2d")!;
  ctx.font = `${size * PX_PER_PT}px ${FONT}`;
  return ctx;
}
export const measure = (text: string, size: number = LETTER.size) => context(size).measureText(text).width / PX_PER_PT;

export type Text = {
  text: string; x: number; y: number; w: number;
  align?: "right" | "center" | "justify"; size?: number; color?: string;
};

/** One line as a PNG, because pdf-lib cannot shape Devanagari and the browser can. */
export async function drawText(
  pdf: PDFDocument, page: PDFPage, { text, x, y, w, align, size = LETTER.size, color = LETTER.color }: Text,
) {
  const ctx = context(size);
  const { canvas, font } = ctx;
  const height = size * 2.4;
  canvas.width = Math.ceil((w + MARGIN * 2) * PX_PER_PT);
  canvas.height = Math.ceil(height * PX_PER_PT);
  ctx.font = font; // resizing a canvas resets it
  ctx.fillStyle = color;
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
    const spare = free - ctx.measureText(text).width;
    ctx.fillText(text, start + (align === "right" ? spare : align === "center" ? spare / 2 : 0), baseline);
  }
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Export failed"))), "image/png"),
  );
  const image = await pdf.embedPng(await blob.arrayBuffer());
  const drawn = { width: canvas.width / PX_PER_PT, height: canvas.height / PX_PER_PT };
  page.drawImage(image, { x: x - MARGIN, y: page.getHeight() - y - drawn.height / 2, ...drawn });
}

/** The dotted line of a blank. */
export function drawDots(page: PDFPage, x: number, y: number, end: number = LETTER.right) {
  const at = page.getHeight() - y;
  page.drawLine({
    start: { x, y: at }, end: { x: end, y: at }, thickness: 1.6, color: INK,
    dashArray: [0, 3.4], lineCap: LineCapStyle.Round,
  });
}

/** The signature, as large as fits and in the middle of its place. */
export async function drawSignature(
  pdf: PDFDocument, page: PDFPage, signature: string, box: { x: number; y: number; w: number; h: number },
) {
  if (!signature) return;
  const image = await pdf.embedPng(signature);
  const { width, height } = image.scaleToFit(box.w, box.h);
  page.drawImage(image, {
    x: box.x + (box.w - width) / 2, y: page.getHeight() - box.y - (box.h + height) / 2, width, height,
  });
}
