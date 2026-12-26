/**
 * Draws the office stamps, assets/campus_stamp.png and assets/tu_stamp.png: the TU emblem with the
 * office's name curved below it, like the rubber stamps. Run it with `bun run letter:template`.
 */
import { readFile, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";

const STAMPS = [
  {
    file: "campus_stamp.png", color: "#2f62a8",
    lines: ["त्रिभुवन विश्वविद्यालय", "इन्जिनियरिङ्ग अध्ययन संस्थान", "पुल्चोक क्याम्पस"],
  },
  {
    file: "tu_stamp.png", color: "#5b2fb0",
    lines: ["त्रिभुवन विश्वविद्यालय", "विद्यार्थी कल्याण तथा खेलकुद निर्देशनालय", "कीर्तिपुर, काठमाण्डौ"],
  },
];

const data = async (file: string, type: string) => `data:${type};base64,${(await readFile(file)).toString("base64")}`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
try {
  const tab = await browser.newPage();
  await tab.setContent(`<style>@font-face{font-family:Deva;font-weight:100 900;src:url(${await data("public/fonts/deva.woff2", "font/woff2")})}</style>`);
  const emblem = await data("assets/tu_emblem.png", "image/png");
  for (const { file, color, lines } of STAMPS) {
    const png = await tab.evaluate(async ({ emblem, color, lines }) => {
      const make = (width: number, height: number) => {
        const canvas = Object.assign(document.createElement("canvas"), { width, height });
        return { canvas, ctx: canvas.getContext("2d")! };
      };
      const FONT = "700 46px Deva";
      await document.fonts.load(FONT, lines.join(""));
      const image = new Image();
      image.src = emblem;
      await image.decode();

      const { canvas, ctx } = make(800, 640);
      const [cx, cy] = [400, 200];
      ctx.drawImage(image, cx - 145, cy - 173, 290, 346);
      lines.forEach((text, i) => {
        const radius = 230 + i * 66;
        // Drawn flat first, so that the browser shapes the Devanagari, then bent in thin slices.
        const flat = make(1400, 90);
        flat.ctx.font = FONT;
        flat.ctx.textBaseline = "middle";
        const width = Math.ceil(flat.ctx.measureText(text).width);
        flat.ctx.fillText(text, 0, 48);
        for (let x = 0; x < width; x++) {
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(-(x - width / 2) / radius);
          ctx.drawImage(flat.canvas, x, 0, 1, 90, -0.7, radius - 45, 1.4, 90);
          ctx.restore();
        }
      });
      ctx.globalCompositeOperation = "source-in";
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Cut to the ink: the stamp must not reach further than it looks.
      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      let [left, top, right, bottom] = [canvas.width, canvas.height, 0, 0];
      for (let y = 0; y < canvas.height; y++)
        for (let x = 0; x < canvas.width; x++)
          if (data[(y * canvas.width + x) * 4 + 3]! > 8) {
            [left, top] = [Math.min(left, x), Math.min(top, y)];
            [right, bottom] = [Math.max(right, x + 1), Math.max(bottom, y + 1)];
          }
      if (left === 0 || right === canvas.width || bottom === canvas.height) throw new Error("The stamp is cut off");
      const cut = make(right - left, bottom - top);
      cut.ctx.drawImage(canvas, -left, -top);
      return cut.canvas.toDataURL("image/png");
    }, { emblem, color, lines });
    await writeFile(`assets/${file}`, Buffer.from(png.split(",")[1]!, "base64"));
    console.log(`Wrote assets/${file}`);
  }
} finally {
  await browser.close();
}
