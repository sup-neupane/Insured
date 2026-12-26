import {
  concatTransformationMatrix, drawObject, degrees, PDFDocument, PDFName, PDFNumber,
  popGraphicsState, pushGraphicsState, type PDFPage,
} from "pdf-lib";
import type { StampPlacement } from "@/lib/letter";
import { CAMPUS_LETTER } from "@/lib/office-layout";
import { toPdfPlacement, type PageBox } from "./coords";

/**
 * Puts the stamp on a document. The browser preview and the server both run this file, and it
 * adds no dates or random names, so the same input gives the same bytes in both.
 */

/** Its message may be shown to the officer. */
export class StampError extends Error {}

export type Size = { width: number; height: number };
export type StampCorner = "top-left" | "bottom-right";

const DEFAULT_WIDTH = 100;
const MARGIN = 36;
const MIN_WIDTH = 30;
const A4 = { short: 595.28, long: 841.89 };
/** Decoding a PNG needs 4 bytes per pixel, so a small file can still exhaust the memory. */
const MAX_PNG_PIXELS = 40_000_000;
/** Points. Forgives floating-point noise at the page edge. */
const TOLERANCE = 0.01;

const clamp = (value: number, max: number) => Math.min(Math.max(value, 0), Math.max(0, max));

/** `ratio` is the height of the stamp image divided by its width. */
export function fitStamp({ page, ...at }: StampPlacement, sheet: Size, ratio: number): StampPlacement {
  const w = Math.min(at.w, sheet.width, sheet.height / ratio);
  return { page, x: clamp(at.x, sheet.width - w), y: clamp(at.y, sheet.height - w * ratio), w };
}

/** On the line that the campus letter has for it. */
export function defaultSignature(sheet: Size, ratio: number): StampPlacement {
  const { signX, signY, signW } = CAMPUS_LETTER;
  const w = Math.min(signW - 20, 44 / ratio);
  return fitStamp({ page: 0, x: signX + (signW - w) / 2, y: signY + 4 - w * ratio, w }, sheet, ratio);
}

export function defaultStamp(corner: StampCorner, sheet: Size, ratio: number): StampPlacement {
  const at = corner === "top-left"
    ? { x: MARGIN, y: MARGIN }
    : { x: sheet.width - DEFAULT_WIDTH - MARGIN, y: sheet.height - DEFAULT_WIDTH * ratio - MARGIN };
  return fitStamp({ page: 0, ...at, w: DEFAULT_WIDTH }, sheet, ratio);
}

/** Resizes from the bottom-right corner, which stops at the page edge. */
export function resizeStamp(start: StampPlacement, dx: number, dy: number, sheet: Size, ratio: number): StampPlacement {
  const max = Math.min(sheet.width - start.x, (sheet.height - start.y) / ratio);
  const w = start.w + (dx + dy / ratio) / 2;
  return { ...start, w: Math.min(Math.max(w, MIN_WIDTH), max) };
}

export function pngSize(bytes: Uint8Array): Size {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

/** What the officer places the stamp on: a PDF as it is, an image as an upright one-page PDF. */
export async function toPdf(source: Uint8Array, mimeType: string): Promise<Uint8Array> {
  return mimeType === "application/pdf" ? source : (await open(source, mimeType)).save();
}

/** An uploaded signature: a PNG and where it goes. */
export type Signature = { image: Uint8Array; placement: StampPlacement };

export async function stampPdf(
  source: Uint8Array, mimeType: string, stamp: Uint8Array, placement: StampPlacement, signature?: Signature,
): Promise<Uint8Array> {
  const pdf = await open(source, mimeType);
  // The signature first, so that the stamp lies over it as on paper.
  if (signature) await place(pdf, signature.image, signature.placement, "signature");
  await place(pdf, stamp, placement, "stamp");
  return pdf.save();
}

async function place(pdf: PDFDocument, png: Uint8Array, placement: StampPlacement, what: "stamp" | "signature") {
  if (placement.page >= pdf.getPageCount()) throw new StampError(`The ${what} is on a page that does not exist.`);
  const page = pdf.getPage(placement.page);
  const image = await pdf.embedPng(new Uint8Array(png));
  const rect = { x: placement.x, y: placement.y, w: placement.w, h: placement.w * (image.height / image.width) };

  const { crop, rotation, unit, width, height } = display(page);
  if (rect.x < 0 || rect.y < 0 || rect.x + rect.w > width + TOLERANCE || rect.y + rect.h > height + TOLERANCE)
    throw new StampError(`The ${what} must be completely on the page.`);

  const own = { x: rect.x / unit, y: rect.y / unit, w: rect.w / unit, h: rect.h / unit };
  const { rotate, ...at } = toPdfPlacement(own, crop, rotation);
  page.drawImage(image, { ...at, rotate: degrees(rotate) });
}

async function open(source: Uint8Array, mimeType: string): Promise<PDFDocument> {
  if (mimeType === "application/pdf") return PDFDocument.load(source, { updateMetadata: false });
  try {
    return await imagePage(new Uint8Array(source), mimeType);
  } catch (error) {
    if (error instanceof StampError) throw error;
    throw new StampError("This image cannot be stamped here. Download it, stamp it and upload the scan.");
  }
}

/** The page as pdf.js shows it: only the visible part, turned, in units of 1/72 inch. */
function display(page: PDFPage) {
  const media = page.getMediaBox();
  const crop = intersect(page.getCropBox(), media) ?? media;
  const rotation = page.getRotation().angle;
  const userUnit = page.node.lookup(PDFName.of("UserUnit"));
  const unit = userUnit instanceof PDFNumber && userUnit.asNumber() > 0 ? userUnit.asNumber() : 1;
  const [width, height] = rotation % 180 === 0 ? [crop.width, crop.height] : [crop.height, crop.width];
  return { crop, rotation, unit, width: width * unit, height: height * unit };
}

function intersect(a: PageBox, b: PageBox): PageBox | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const width = Math.min(a.x + a.width, b.x + b.width) - x;
  const height = Math.min(a.y + a.height, b.y + b.height) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}

/** One page as large as the image fits on A4, so 100 points mean the same on photos and PDFs. */
async function imagePage(bytes: Uint8Array, mimeType: string): Promise<PDFDocument> {
  const jpg = mimeType === "image/jpeg";
  if (!jpg) {
    const { width, height } = pngSize(bytes);
    if (width * height > MAX_PNG_PIXELS)
      throw new StampError("This image is too large to stamp here. Download it, stamp it and upload the scan.");
  }
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const image = jpg ? await pdf.embedJpg(bytes) : await pdf.embedPng(bytes);
  const orientation = jpg ? jpgOrientation(bytes) : 1;
  const [w, h] = orientation >= 5 ? [image.height, image.width] : [image.width, image.height];
  const scale = Math.min((w > h ? A4.long : A4.short) / w, (w > h ? A4.short : A4.long) / h);
  const [W, H] = [w * scale, h * scale];

  const page = pdf.addPage([W, H]);
  // Maps the unit square an image is drawn in onto the page, for each EXIF orientation.
  const matrices: [number, number, number, number, number, number][] = [
    [W, 0, 0, H, 0, 0], [-W, 0, 0, H, W, 0], [-W, 0, 0, -H, W, H], [W, 0, 0, -H, 0, H],
    [0, -H, -W, 0, W, H], [0, -H, W, 0, 0, H], [0, H, W, 0, 0, 0], [0, H, -W, 0, W, 0],
  ];
  page.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(...matrices[orientation - 1]!),
    drawObject(page.node.newXObject("Image", image.ref)),
    popGraphicsState(),
  );
  return pdf;
}

/** The EXIF orientation, 1 to 8. Anything missing or broken counts as 1, upright. */
export function jpgOrientation(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  try {
    // Segments: a marker, then a length that includes itself. 0xFFDA starts the picture.
    for (let at = 2; view.getUint8(at) === 0xff && view.getUint8(at + 1) !== 0xda; at += 2 + view.getUint16(at + 2)) {
      if (view.getUint16(at) !== 0xffe1 || view.getUint32(at + 4) !== 0x45786966) continue; // "Exif"
      const tiff = at + 10;
      const little = view.getUint16(tiff) === 0x4949;
      const directory = tiff + view.getUint32(tiff + 4, little);
      for (let i = 0; i < view.getUint16(directory, little); i++) {
        const entry = directory + 2 + i * 12;
        if (view.getUint16(entry, little) !== 0x0112) continue;
        const value = view.getUint16(entry + 8, little);
        return value >= 1 && value <= 8 ? value : 1;
      }
    }
  } catch {
    // Read past the end.
  }
  return 1;
}
