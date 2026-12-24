import { degrees, PDFDocument } from "pdf-lib";
import { FONT_STACK, LINE_HEIGHT, type TextBox } from "@/lib/letter";
import { toPdfPlacement } from "@/lib/pdf/coords";

const PX_PER_PT = 4; // about 290 dpi
const PAD = 2; // points; room for matras and overhangs

function wrap(ctx: CanvasRenderingContext2D, text: string, max: number) {
  const graphemes = new Intl.Segmenter("ne");
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const token of paragraph.split(/(\s+)/)) {
      if (ctx.measureText(line + token).width <= max) {
        line += token;
        continue;
      }
      if (line.trim()) lines.push(line.trimEnd());
      line = "";
      if (!token.trim()) continue;
      // A word wider than the box breaks between graphemes, never inside one.
      for (const { segment } of graphemes.segment(token)) {
        if (line && ctx.measureText(line + segment).width > max) {
          lines.push(line);
          line = "";
        }
        line += segment;
      }
    }
    lines.push(line);
  }
  return lines;
}

async function renderBox(box: TextBox) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  const font = `${box.size * PX_PER_PT}px ${FONT_STACK}`;
  ctx.font = font;
  const lines = wrap(ctx, box.text, box.w * PX_PER_PT);
  const lineHeight = box.size * LINE_HEIGHT;
  const height = Math.max(box.h, lines.length * lineHeight);
  canvas.width = Math.ceil((box.w + PAD * 2) * PX_PER_PT);
  canvas.height = Math.ceil((height + PAD * 2) * PX_PER_PT);
  ctx.font = font; // resizing a canvas resets it
  ctx.fillStyle = "#11140f";
  const metrics = ctx.measureText("Hg");
  const ascent = metrics.fontBoundingBoxAscent;
  const descent = metrics.fontBoundingBoxDescent;
  const baseline = (lineHeight * PX_PER_PT - ascent - descent) / 2 + ascent;
  lines.forEach((line, i) =>
    ctx.fillText(line, PAD * PX_PER_PT, (PAD + i * lineHeight) * PX_PER_PT + baseline),
  );
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Export failed"))), "image/png"),
  );
  const rect = { x: box.x - PAD, y: box.y - PAD, w: canvas.width / PX_PER_PT, h: canvas.height / PX_PER_PT };
  return { png: new Uint8Array(await blob.arrayBuffer()), rect };
}

export async function exportPdf(template: Uint8Array, boxes: TextBox[]) {
  await Promise.all([
    document.fonts.load("16px Figtree", "A"),
    document.fonts.load("16px Deva", "क"),
  ]);
  const pdf = await PDFDocument.load(template);
  for (const box of boxes) {
    if (!box.text.trim() || box.page >= pdf.getPageCount()) continue;
    const page = pdf.getPage(box.page);
    const { png, rect } = await renderBox(box);
    const { rotate, ...at } = toPdfPlacement(rect, page.getCropBox(), page.getRotation().angle);
    page.drawImage(await pdf.embedPng(png), { ...at, rotate: degrees(rotate) });
  }
  return pdf.save();
}