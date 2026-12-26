import { PDFDocument, rgb, type PDFPage } from "pdf-lib";
import { toNepaliDigits } from "@/lib/letter";
import { wrap } from "@/lib/letter-layout";
import { campusBody, OFFICE_FORM, printedDate, tuBody, type OfficeForm, type OfficeValues } from "@/lib/office-forms";
import { CAMPUS_LETTER, OPD_TICKET, TU_LETTER } from "@/lib/office-layout";
import { drawDots, drawSignature, drawText, LetterError, loadFonts, measure, tidy, type Text } from "./draw";

/** Text on one line, smaller if it is too long. */
async function fit(pdf: PDFDocument, page: PDFPage, text: Text & { size: number }) {
  const value = tidy(text.text);
  if (!value) return;
  await drawText(pdf, page, { ...text, text: value, size: text.size * Math.min(1, text.w / measure(value, text.size)) });
}

type Block = { x: number; y: number; w: number; size: number; pitch: number; maxLines: number; label: string };

function check(lines: string[], { maxLines, label }: Block) {
  if (lines.length > maxLines) throw new LetterError(`${label} is too long. It must fit on ${maxLines} lines.`);
}

/** A justified paragraph. Returns the middle of its last line. */
async function paragraph(pdf: PDFDocument, page: PDFPage, text: string, block: Block & { indent?: number }) {
  const { x, y, w, size, pitch, indent = 0 } = block;
  const value = tidy(text);
  const width = (part: string) => measure(part, size);
  const first = wrap(value, w - indent, width)[0] ?? "";
  const lines = [first, ...wrap(value.slice(first.length), w, width)];
  check(lines, block);
  for (const [i, line] of lines.entries()) {
    const shift = i === 0 ? indent : 0;
    await drawText(pdf, page, {
      text: line, x: x + shift, y: y + i * pitch, w: w - shift, size, align: i < lines.length - 1 ? "justify" : undefined,
    });
  }
  return y + (lines.length - 1) * pitch;
}

/** Keeps the line breaks that were typed. */
async function list(pdf: PDFDocument, page: PDFPage, text: string, block: Block) {
  const lines = text.split("\n").flatMap((line) => wrap(tidy(line), block.w, (part) => measure(part, block.size)));
  check(lines, block);
  for (const [i, line] of lines.entries())
    await drawText(pdf, page, { text: line, x: block.x, y: block.y + i * block.pitch, w: block.w, size: block.size });
}

type Values = Record<string, string>;
const date = (text: string | undefined) => printedDate(text ?? "") ?? "";

async function campus(pdf: PDFDocument, page: PDFPage, text: Values) {
  const L = CAMPUS_LETTER;
  const { size } = L;
  await fit(pdf, page, { text: toNepaliDigits(text.ref!), x: L.ref.valueX, y: L.ref.y, w: L.ref.w, size });
  await fit(pdf, page, { text: date(text.date), x: L.date.valueX, y: L.date.y, w: L.right - L.date.valueX + 8, size });
  const end = await paragraph(pdf, page, campusBody(text), {
    x: L.left, y: L.bodyY, w: L.right - L.left, size, pitch: L.pitch, indent: L.indent, maxLines: L.maxLines, label: "The letter",
  });
  // The Campus Chief signs and stamps above the dots at the next stage.
  const y = Math.max(L.signY, end + 70);
  drawDots(page, L.signX, y, L.signX + L.signW);
  const under = { x: L.signX - 10, w: L.signW + 20, size, align: "center" } as const;
  const signer = tidy(text.signer!);
  await fit(pdf, page, { ...under, text: signer && `(${signer})`, y: y + 17 });
  await fit(pdf, page, { ...under, text: text.signerTitle!, y: y + 37 });
}

async function tu(pdf: PDFDocument, page: PDFPage, text: Values, { signature }: OfficeValues, stamp: Uint8Array | null) {
  const L = TU_LETTER;
  const { size, pitch } = L;
  await fit(pdf, page, { text: toNepaliDigits(text.ref!), x: L.ref.valueX, y: L.ref.y, w: L.ref.w, size });
  await fit(pdf, page, { text: date(text.date), x: L.date.valueX, y: L.date.y, w: 80, size });
  const end = await paragraph(pdf, page, tuBody(text), {
    x: L.left, y: L.bodyY, w: L.right - L.left, size, pitch, maxLines: L.maxLines, label: "The letter",
  });
  await fit(pdf, page, { text: "संलग्नः परिचयपत्रको फोटोकपी थान १", x: L.left, y: end + pitch + 6, w: 300, size });
  await fit(pdf, page, { text: "सिफारिस पत्र थान १", x: L.left + 30, y: end + pitch * 2 + 6, w: 270, size });

  const y = Math.max(L.signY, end + pitch * 2 + 70);
  drawDots(page, L.signX, y, L.signX + L.signW);
  await drawSignature(pdf, page, signature, { x: L.signX, y: y - 40, w: L.signW, h: 44 });
  await fit(pdf, page, { text: text.signer!, x: L.signX, y: y + 15, w: 165, size });
  await fit(pdf, page, { text: text.signerTitle!, x: L.signX, y: y + 33, w: 165, size });
  if (stamp) {
    const image = await pdf.embedPng(stamp);
    const height = L.stamp.w * (image.height / image.width);
    page.drawImage(image, { x: L.stamp.x, y: page.getHeight() - y - height / 2, width: L.stamp.w, height });
  }
}

async function opd(pdf: PDFDocument, [front, back]: [PDFPage, PDFPage], text: Values, { signature }: OfficeValues) {
  const { label, back: B, notes, allergy, ticketNo } = OPD_TICKET;
  await fit(pdf, front, { text: text.ticketNo!, ...ticketNo, size: 15, color: "#c2347e" });
  await list(pdf, front, text.notes!, {
    x: notes.x + 10, y: notes.firstY, w: notes.w - 20, size: 11, pitch: 18, maxLines: notes.maxLines, label: "Unit and doctors",
  });
  await fit(pdf, front, { text: text.allergy!, x: allergy.x + 8, y: allergy.y + allergy.h / 2, w: allergy.w - 16, size: 11 });
  const shown: Values = { ...text, date: date(text.date) };
  for (const [i, [left, , right]] of label.rows.entries()) {
    const y = label.y + i * label.pitch;
    const w = right ? label.valueW : label.rightX + label.rightW - label.valueX;
    await fit(pdf, front, { text: shown[left]!, x: label.valueX, y, w, size: label.size });
    if (right) await fit(pdf, front, { text: shown[right]!, x: label.rightValueX, y, w: label.rightW, size: label.size });
  }

  // On paper a sticker says whose page this is.
  const patient = [text.name, text.hospitalNo].filter((part) => part?.trim()).join(" · ");
  await fit(pdf, back, { text: patient, x: B.x + 6, y: B.header.y + B.header.h / 2, w: 190, size: 10.5 });
  const block = { x: B.x + 8, w: B.w - 16, size: 11, pitch: B.linePitch };
  await list(pdf, back, text.advice!, { ...block, y: B.advice.firstY, maxLines: B.advice.maxLines, label: "The advice" });
  await list(pdf, back, text.plan!, { ...block, y: B.plan.firstY, maxLines: B.plan.maxLines, label: "Rx / advice / plan" });
  await fit(pdf, back, { text: text.referDept!, x: B.deptX, y: B.referY, w: B.deptW, size: 10.5 });
  if (text.urgency === "ROUTINE" || text.urgency === "URGENT") {
    const { x, w } = B.urgency[text.urgency];
    back.drawEllipse({
      x: x + w / 2, y: back.getHeight() - B.referY, xScale: w / 2 + 5, yScale: 10, borderWidth: 1.1, borderColor: rgb(0.07, 0.08, 0.06),
    });
  }
  await fit(pdf, back, { text: text.doctor!, x: B.nameX, y: B.signY, w: B.nameW, size: 11 });
  await drawSignature(pdf, back, signature, B.signature);
}

/** The finished letter. Blanks that are not filled in yet look like the printed form. */
export async function buildOfficeLetter(form: OfficeForm, template: Uint8Array, values: OfficeValues, stamp: Uint8Array | null) {
  const { text } = values;
  await loadFonts(`${Object.values(text).join("")}${campusBody(text)}${tuBody(text)}०१२३४५६७८९संलग्नः परिचयपत्रको फोटोकपी थान सिफारिस पत्र`);
  const pdf = await PDFDocument.create();
  pdf.setTitle(OFFICE_FORM[form].fileName.replace(/\.pdf$/, "").replaceAll("_", " "));
  const { page: sheet } = { CAMPUS: CAMPUS_LETTER, TU: TU_LETTER, OPD: OPD_TICKET }[form];
  const layers = await pdf.embedPdf(template, form === "OPD" ? [0, 1] : [0]);
  const pages = layers.map((layer) => {
    const page = pdf.addPage([sheet.width, sheet.height]);
    page.drawPage(layer, { x: 0, y: sheet.height - layer.height });
    return page;
  });
  if (form === "CAMPUS") await campus(pdf, pages[0]!, text);
  else if (form === "TU") await tu(pdf, pages[0]!, text, values, stamp);
  else await opd(pdf, [pages[0]!, pages[1]!], text, values);
  return pdf.save();
}
