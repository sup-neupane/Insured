import { describe, expect, test } from "bun:test";
import { degrees, PDFDocument, PDFName, PDFNumber } from "pdf-lib";
import { getDocument, OPS, Util } from "pdfjs-dist/legacy/build/pdf.mjs";
import { stampPlacementSchema } from "@/lib/letter";
import { defaultStamp, fitStamp, jpgOrientation, pngSize, resizeStamp, stampPdf, toPdf } from "@/lib/pdf/stamp";

const stamp = new Uint8Array(await Bun.file("assets/stamp.png").arrayBuffer());
const RATIO = 197 / 192;
const at = { page: 0, x: 30, y: 40, w: 100 };

async function pdf(pages = 1, change: (doc: PDFDocument) => void = () => {}) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage([300, 500]);
  change(doc);
  return doc.save();
}

/**
 * Where pdf.js, which draws every preview, puts the images of a page: the displayed corners in
 * points from the top left. Independent of the code that placed them.
 */
async function images(bytes: Uint8Array, page = 0) {
  const task = getDocument({ data: bytes.slice(), verbosity: 0 });
  const proxy = await (await task.promise).getPage(page + 1);
  const viewport = proxy.getViewport({ scale: 1 });
  const { fnArray, argsArray } = await proxy.getOperatorList();
  const found: { topLeft: number[]; topRight: number[]; bottomRight: number[] }[] = [];
  const stack: number[][] = [];
  let ctm = viewport.transform as number[];
  fnArray.forEach((fn, i) => {
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop()!;
    else if (fn === OPS.transform) ctm = Util.transform(ctm, argsArray[i]);
    else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject) {
      const [a, b, c, d, e, f] = ctm as [number, number, number, number, number, number];
      const point = (x: number, y: number) => [a * x + c * y + e, b * x + d * y + f].map((n) => Math.round(n * 100) / 100 + 0);
      found.push({ topLeft: point(0, 1), topRight: point(1, 1), bottomRight: point(1, 0) });
    }
  });
  await task.destroy();
  return { found, width: viewport.width, height: viewport.height };
}

/** The corners of an upright stamp. */
const upright = ({ x, y, w }: typeof at) => {
  const round = (n: number) => Math.round(n * 100) / 100;
  return { topLeft: [x, y], topRight: [x + w, y], bottomRight: [x + w, round(y + w * RATIO)] };
};

test("a signature is drawn under the stamp, each at its own place", async () => {
  const placement = { page: 0, x: 150, y: 300, w: 60 };
  const { found } = await images(await stampPdf(await pdf(), "application/pdf", stamp, at, { image: stamp, placement }));
  expect(found).toEqual([upright(placement), upright(at)]);
  await expect(stampPdf(await pdf(), "application/pdf", stamp, at, { image: stamp, placement: { ...placement, x: 290 } }))
    .rejects.toThrow("The signature must be completely on the page.");
});

describe("the stamp lands upright where it was placed", () => {
  for (const rotation of [0, 90, 180, 270]) {
    test(`page rotated by ${rotation}`, async () => {
      const source = await pdf(1, (doc) => doc.getPage(0).setRotation(degrees(rotation)));
      expect((await images(await stampPdf(source, "application/pdf", stamp, at))).found).toEqual([upright(at)]);
    });

    test(`cropped page rotated by ${rotation}`, async () => {
      const source = await pdf(1, (doc) => {
        doc.getPage(0).setCropBox(20, 60, 250, 300);
        doc.getPage(0).setRotation(degrees(rotation));
      });
      expect((await images(await stampPdf(source, "application/pdf", stamp, at))).found).toEqual([upright(at)]);
    });
  }

  test("a crop box larger than the page, and a page with its own unit", async () => {
    const crop = await pdf(1, (doc) => doc.getPage(0).setCropBox(-50, -50, 900, 900));
    expect((await images(await stampPdf(crop, "application/pdf", stamp, at))).found).toEqual([upright(at)]);
    const unit = await pdf(1, (doc) => doc.getPage(0).node.set(PDFName.of("UserUnit"), PDFNumber.of(2)));
    const low = { ...at, y: 800 };
    expect((await images(await stampPdf(unit, "application/pdf", stamp, low))).found).toEqual([upright(low)]);
  });

  test("only the chosen page of several gets it", async () => {
    const result = await stampPdf(await pdf(3), "application/pdf", stamp, { ...at, page: 1 });
    expect((await images(result, 0)).found).toEqual([]);
    expect((await images(result, 1)).found).toEqual([upright(at)]);
    expect((await images(result, 2)).found).toEqual([]);
  });
});

test("the same input gives the same bytes, and the source is not changed", async () => {
  for (const [source, type] of [[await pdf(2), "application/pdf"], [stamp, "image/png"]] as const) {
    const copy = source.slice();
    const first = await stampPdf(source, type, stamp, at);
    await Bun.sleep(1100); // PDF dates have a resolution of one second.
    expect(await stampPdf(source, type, stamp, at)).toEqual(first);
    expect(source).toEqual(copy);
  }
});

describe("a stamp that is not completely on the page is refused", () => {
  const height = 100 * RATIO;
  test.each([
    { ...at, x: 200.5 }, { ...at, y: 500 - height + 0.5 }, { ...at, x: -1 }, { ...at, w: 301, x: 0 }, { ...at, page: 1 },
  ])("%j", async (placement) => {
    expect(await stampPdf(await pdf(), "application/pdf", stamp, placement).catch((e: Error) => e.message)).toMatch(/page/);
  });
  test("the exact edge is fine", async () => {
    await stampPdf(await pdf(), "application/pdf", stamp, { ...at, x: 200, y: 500 - height });
  });
  test("a turned page is measured as it is shown", async () => {
    const source = await pdf(1, (doc) => doc.getPage(0).setRotation(degrees(90)));
    await stampPdf(source, "application/pdf", stamp, { ...at, x: 400 });
  });
  test("the schema refuses broken numbers", () => {
    for (const bad of [{ page: 0.5 }, { page: -1 }, { page: 10 }, { x: -1 }, { y: Number.NaN }, { w: 0 }, { w: Infinity }])
      expect(stampPlacementSchema.safeParse({ ...at, ...bad }).success).toBe(false);
  });
});

/** Start, a frame header of 16 by 8 pixels with three colours, end. Placing it needs no picture data. */
const JPG = new Uint8Array([
  0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 8, 0, 16, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0, 0xff, 0xd9,
]);
function photo(orientation: number, little = false) {
  const exif = new DataView(new ArrayBuffer(36));
  exif.setUint16(0, 0xffe1);
  exif.setUint16(2, 34);
  exif.setUint32(4, 0x45786966);
  exif.setUint16(10, little ? 0x4949 : 0x4d4d);
  exif.setUint16(12, 42, little);
  exif.setUint32(14, 8, little);
  exif.setUint16(18, 1, little);
  exif.setUint16(20, 0x0112, little);
  exif.setUint16(22, 3, little);
  exif.setUint32(24, 1, little);
  exif.setUint16(28, orientation, little);
  return new Uint8Array(Buffer.concat([JPG.slice(0, 2), new Uint8Array(exif.buffer), JPG.slice(2)]));
}

describe("photos", () => {
  // From the EXIF standard: where the first row's two ends are shown.
  const SHOWN = [
    ["left top", "right top"], ["right top", "left top"], ["right bottom", "left bottom"], ["left bottom", "right bottom"],
    ["left top", "left bottom"], ["right top", "right bottom"], ["right bottom", "right top"], ["left bottom", "left top"],
  ] as const;

  for (const [i, expected] of SHOWN.entries()) {
    test(`EXIF orientation ${i + 1}`, async () => {
      for (const little of [false, true]) expect(jpgOrientation(photo(i + 1, little))).toBe(i + 1);
      const { found, width, height } = await images(await stampPdf(photo(i + 1), "image/jpeg", stamp, at));
      const name = ([x, y]: number[]) => `${x! < width / 2 ? "left" : "right"} ${y! < height / 2 ? "top" : "bottom"}`;
      expect(found.length).toBe(2);
      expect([name(found[0]!.topLeft), name(found[0]!.topRight)]).toEqual([...expected]);
      expect(width > height).toBe(i < 4);
      expect(Math.max(width, height)).toBeCloseTo(841.89, 1);
      // The stamp itself is upright on every photo.
      expect(found[1]).toEqual(upright(at));
    });
  }

  test("no EXIF, a wrong value or a cut-off file counts as upright", () => {
    expect(jpgOrientation(JPG)).toBe(1);
    expect(jpgOrientation(photo(9))).toBe(1);
    expect(jpgOrientation(photo(6).slice(0, 25))).toBe(1);
    expect(jpgOrientation(new Uint8Array([0xff, 0xd8]))).toBe(1);
  });

  test("a PNG becomes one page that fits A4; a PDF stays as it is", async () => {
    const { found, width, height } = await images(await toPdf(stamp, "image/png"));
    expect(found.length).toBe(1);
    expect(width).toBeCloseTo(595.28, 1);
    expect(height / width).toBeCloseTo(RATIO, 3);
    const source = await pdf();
    expect(await toPdf(source, "application/pdf")).toBe(source);
  });

  test("a broken or huge image is refused with a message for the officer", async () => {
    const message = (bytes: Uint8Array, type: string) => toPdf(bytes, type).then(() => "", (e: Error) => e.message);
    expect(await message(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), "image/jpeg")).toContain("cannot be stamped here");
    const huge = stamp.slice();
    new DataView(huge.buffer).setUint32(16, 100_000);
    new DataView(huge.buffer).setUint32(20, 100_000);
    expect(await message(huge, "image/png")).toContain("too large to stamp");
  });
});

describe("placing", () => {
  const sheet = { width: 300, height: 500 };
  test("the default positions", () => {
    expect(pngSize(stamp)).toEqual({ width: 192, height: 197 });
    expect(defaultStamp("top-left", sheet, RATIO)).toEqual({ page: 0, x: 36, y: 36, w: 100 });
    expect(defaultStamp("bottom-right", sheet, RATIO)).toEqual({ page: 0, x: 164, y: 500 - 100 * RATIO - 36, w: 100 });
  });
  test("moving and resizing stop at the page edge", () => {
    expect(fitStamp({ ...at, x: 999, y: -5 }, sheet, RATIO)).toEqual({ ...at, x: 200, y: 0 });
    expect(resizeStamp(at, 9999, 9999, sheet, RATIO).w).toBe(270);
    expect(resizeStamp(at, -9999, -9999, sheet, RATIO).w).toBe(30);
    expect(resizeStamp(at, 20, 20 * RATIO, sheet, RATIO).w).toBeCloseTo(120, 6);
  });
  test("every position the browser can produce is accepted, also on tiny pages", async () => {
    for (const size of [[300, 500], [50, 400], [400, 40]] as const) {
      const [width, height] = size;
      const doc = await PDFDocument.create();
      doc.addPage([width, height]);
      const source = await doc.save();
      for (const corner of ["top-left", "bottom-right"] as const) {
        const first = defaultStamp(corner, { width, height }, RATIO);
        const grown = resizeStamp(first, 999, 999, { width, height }, RATIO);
        for (const placement of [first, grown, fitStamp({ ...first, x: 999, y: 999 }, { width, height }, RATIO)])
          await stampPdf(source, "application/pdf", stamp, placement);
      }
    }
  });
});
