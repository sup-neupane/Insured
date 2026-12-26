import { MAX_FILE_BYTES, MAX_SIGNATURE_CHARS } from "@/lib/letter";

/** Its message may be shown to the person who signs. */
export class SignatureError extends Error {}

const READ_SIZE = 1200;
const OUTPUT_SIZES = [600, 400, 250];

function canvas(width: number, height: number) {
  const element = Object.assign(document.createElement("canvas"), { width, height });
  return element.getContext("2d", { willReadFrequently: true })!;
}

/**
 * Turns a photo, scan or PNG of a signature into a small PNG data URL: only the ink, on a
 * transparent background, cut to its edges. The original file never leaves the browser.
 */
export async function readSignature(file: File): Promise<string> {
  if (!["image/png", "image/jpeg"].includes(file.type)) throw new SignatureError("Choose a JPG or PNG image.");
  if (file.size > MAX_FILE_BYTES) throw new SignatureError("The image is larger than 10 MB.");
  const picture = await createImageBitmap(file).catch(() => {
    throw new SignatureError("Could not open the image.");
  });
  const scale = Math.min(1, READ_SIZE / Math.max(picture.width, picture.height));
  const [w, h] = [picture.width, picture.height].map((side) => Math.max(1, Math.round(side * scale))) as [number, number];
  const ink = canvas(w, h);
  ink.drawImage(picture, 0, 0, w, h);
  picture.close();
  const image = ink.getImageData(0, 0, w, h);
  const { data } = image;

  let clear = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i]! < 128) clear++;
  // An image that is already cut out keeps its own transparency.
  if (clear < (w * h) / 20) removePaper(data, w, h);

  const box = inkBox(data, w, h);
  if (!box) throw new SignatureError("No signature found. Use dark ink on plain, light paper.");
  ink.putImageData(image, 0, 0);
  for (const size of OUTPUT_SIZES) {
    const fit = Math.min(1, size / Math.max(box.w, box.h));
    const out = canvas(Math.max(1, Math.round(box.w * fit)), Math.max(1, Math.round(box.h * fit)));
    out.imageSmoothingQuality = "high";
    out.drawImage(ink.canvas, box.x, box.y, box.w, box.h, 0, 0, out.canvas.width, out.canvas.height);
    const url = out.canvas.toDataURL("image/png");
    if (url.length <= MAX_SIGNATURE_CHARS) return url;
  }
  throw new SignatureError("The image is too detailed. Crop it to the signature.");
}

/** Makes everything transparent that is not clearly darker than the paper around it, so shadows go too. */
function removePaper(data: Uint8ClampedArray, w: number, h: number) {
  const light = new Float64Array(w * h);
  for (let i = 0; i < light.length; i++)
    light[i] = 0.3 * data[i * 4]! + 0.59 * data[i * 4 + 1]! + 0.11 * data[i * 4 + 2]!;
  // Sums over rectangles, to average any neighbourhood in four reads.
  const sums = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++)
    for (let x = 0, row = 0; x < w; x++) {
      row += light[y * w + x]!;
      sums[(y + 1) * (w + 1) + x + 1] = sums[y * (w + 1) + x + 1]! + row;
    }
  const reach = Math.max(12, Math.round(Math.max(w, h) / 12));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [l, r] = [Math.max(0, x - reach), Math.min(w, x + reach + 1)];
      const [t, b] = [Math.max(0, y - reach), Math.min(h, y + reach + 1)];
      const at = (px: number, py: number) => sums[py * (w + 1) + px]!;
      const paper = (at(r, b) - at(l, b) - at(r, t) + at(l, t)) / ((r - l) * (b - t));
      const i = y * w + x;
      const darker = 1 - light[i]! / Math.max(paper, 1);
      data[i * 4 + 3] = Math.max(0, Math.min(1, (darker - 0.14) / 0.2)) * 255;
    }
}

/** The edges of the ink. A row or column with a single dark pixel is dust. */
function inkBox(data: Uint8ClampedArray, w: number, h: number) {
  const columns = new Uint32Array(w);
  const rows = new Uint32Array(h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (data[(y * w + x) * 4 + 3]! > 100) {
        columns[x]!++;
        rows[y]!++;
      }
  const [x, y] = [columns, rows].map((counts) => counts.findIndex((n) => n > 1)) as [number, number];
  if (x < 0 || y < 0) return null;
  const [right, bottom] = [columns, rows].map((counts) => counts.findLastIndex((n) => n > 1)) as [number, number];
  return { x, y, w: right - x + 1, h: bottom - y + 1 };
}
