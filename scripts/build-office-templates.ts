/**
 * Builds the printed parts of the letters that offices fill in: assets/campus_letter_template.pdf,
 * assets/tu_letter_template.pdf and assets/opd_ticket_template.pdf. Run it with
 * `bun run letter:template` after changing the text.
 *
 * The scans they were retyped from name a real student and hold medical data, so they are not in
 * the repository.
 */
import { readFile, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { CAMPUS_LETTER as C, OPD_TICKET as O, TU_LETTER as T } from "../src/lib/office-layout.ts";

type Options = {
  size?: number; weight?: number; color?: string; align?: "center" | "right"; serif?: boolean; w?: number; underline?: boolean;
};
/** One printed line. `x` is its left end, or its middle or right end when it is aligned there. */
const line = (x: number, y: number, text: string, { size = 12.5, weight = 400, color = "#11140f", align, serif, underline }: Options = {}) =>
  `<p style="left:${x}pt;top:${y}pt;font-size:${size}pt;font-weight:${weight};color:${color};transform:translate(${
    align === "center" ? "-50%" : align === "right" ? "-100%" : "0"},-50%);${serif ? "font-family:'Times New Roman',Times,serif;" : ""}${
    underline ? "text-decoration:underline;text-underline-offset:3pt;" : ""}">${text}</p>`;
const box = (x: number, y: number, w: number, h: number, style: string) =>
  `<div style="left:${x}pt;top:${y}pt;width:${w}pt;height:${h}pt;${style}"></div>`;
const emblem = (x: number, y: number, w: number, color: string) =>
  `<img data-color="${color}" style="left:${x}pt;top:${y}pt;width:${w}pt">`;

const NAVY = "#3b3569";
const BLUE = "#2a5a91";

const campus = [
  emblem(48, 40, 66, NAVY),
  line(81, 134, "Accredited by University Grants", { size: 7.5, weight: 700, color: NAVY, align: "center" }),
  line(81, 146, "Commission (UGC) Nepal 2020", { size: 7.5, weight: 700, color: NAVY, align: "center" }),
  line(158, 42, "त्रिभुवन विश्वविद्यालय", { size: 11, weight: 700, color: NAVY }),
  line(158, 56, "TRIBHUVAN UNIVERSITY", { size: 11, color: NAVY }),
  line(158, 71, "इन्जिनियरिङ्ग अध्ययन संस्थान", { size: 11, weight: 700, color: NAVY }),
  line(158, 85, "INSTITUTE OF ENGINEERING", { size: 11, weight: 500, color: NAVY }),
  line(157, 112, "पुल्चोक क्याम्पस", { size: 29, weight: 700, color: NAVY }),
  line(157, 145, "PULCHOWK CAMPUS", { size: 21, weight: 800, color: NAVY }),
  `<svg viewBox="0 0 24 20" style="left:448pt;top:62pt;width:20pt;fill:${NAVY}"><path d="M2 8C2 0 22 0 22 8v2h-6V7H8v3H2z"/><path d="M8.500 8h7l4 11h-15z"/></svg>`,
  `<svg viewBox="0 0 14 74" style="left:474pt;top:36pt;width:14pt;fill:none;stroke:${NAVY};stroke-width:2.200"><path d="M13 1C3 3 11 34 1 37c10 3 2 34 12 36"/></svg>`,
  ...["5-521260", "5-521611", "5-522104", "5-522809"].map((phone, i) => line(494, 42 + i * 19, phone, { size: 10.5, color: NAVY })),
  line(448, 130, "पुल्चोक, ललितपुर ।", { size: 10, color: NAVY }),
  line(448, 145, "Pulchowk, Lalitpur", { size: 11, color: NAVY }),
  box(40, 164, 515, 1.6, `background:${NAVY}`),
  line(C.ref.x, C.ref.y, "च.नं."),
  line(C.date.x, C.date.y, "मिति :"),
  line(C.left, 274, "श्री विद्यार्थी कल्याण तथा खेलकुद शाखा,"),
  line(C.left, 295, "शिक्षाध्यक्षको कार्यालय,"),
  line(C.left, 316, "त्रिभुवन विश्वविद्यालय, कीर्तिपुर ।"),
  line(297.6, 380, "विषय : सिफारिस गरिदिनुहुन ।", { size: 14, weight: 500, align: "center" }),
];

const middle = 315;
const tu = [
  emblem(60, 56, 62, "#11140f"),
  line(middle, 76, "त्रिभुवन विश्वविद्यालय", { size: 12.5, weight: 600, align: "center" }),
  line(middle, 92, "Tribhuvan University", { size: 13, weight: 700, serif: true, align: "center" }),
  line(middle, 109, "शिक्षाध्यक्षको कार्यालय", { size: 13, weight: 600, align: "center" }),
  line(middle, 126, "OFFICE OF THE RECTOR", { size: 13, weight: 700, serif: true, align: "center" }),
  line(middle, 149, "विद्यार्थी कल्याण तथा खेलकुद निर्देशनालय", { size: 18, weight: 700, align: "center" }),
  line(middle, 172, "Student Welfare and Sports Directorate", { size: 18, weight: 700, serif: true, align: "center" }),
  line(middle, 189, "कीर्तिपुर, काठमाण्डौ, नेपाल", { size: 10, weight: 600, align: "center" }),
  line(middle, 202, "Kirtipur, Kathmandu, Nepal", { size: 10.5, serif: true, align: "center" }),
  line(T.ref.x, T.ref.y, `<span style="font-family:'Times New Roman',Times,serif">Ref. No./</span> पत्र संख्याः`, { size: 12, weight: 500 }),
  line(T.date.x, T.date.y, `<span style="font-family:'Times New Roman',Times,serif">Date/</span> मितिः`, { size: 12, weight: 500 }),
  line(T.left, 268, "श्रीमान् निर्देशकज्यू,"),
  line(T.left, 286, "त्रि.वि. शिक्षण अस्पताल"),
  line(T.left, 304, "महाराजगंज ।"),
  line(T.left, 364, "विषयः <b style=\"font-weight:600;text-decoration:underline;text-underline-offset:3pt\">आवश्यक सहयोग गरिदिने वारे</b> ।"),
  line(T.left, 410, "महोदय,"),
];

const border = `border:1.200pt solid #2c3340;box-sizing:border-box`;
const { back, label } = O;
const front = [
  box(20, 16, 380, 30, `background:${BLUE};border-radius:50%`),
  line(210, 31, "अस्पताललाई सफा र स्वच्छ राखी बिरामीको सेवामा सहयोग गरौं", { size: 11, weight: 700, color: "#fff", align: "center" }),
  line(O.ticketNo.x, 64, "Ticket No.", { size: 10.5, color: "#2c3340" }),
  emblem(24, 62, 58, BLUE),
  line(195, 74, "त्रि. वि. शिक्षण अस्पताल", { size: 16, weight: 700, color: BLUE, align: "center" }),
  line(195, 95, "T.U. Teaching Hospital", { size: 15, weight: 800, color: BLUE, align: "center" }),
  line(195, 112, "Maharajgunj, Kathmandu", { size: 10, color: "#2c3340", align: "center" }),
  line(195, 126, "Tel: 4512303, 4512404, 4512505", { size: 10, color: "#2c3340", align: "center" }),
  box(125, 136, 140, 24, `background:${BLUE};border-radius:4pt`),
  line(195, 148, "O. P. D. Ticket", { size: 14, weight: 800, color: "#fff", align: "center" }),
  box(O.notes.x, O.notes.y, O.notes.w, O.notes.h, border),
  line(210, 337, "कोठा भित्रको छाप हेरेर आफ्नो पालो पर्ने दिनमा मात्र आउनुहोला ।", { size: 10.5, weight: 500, align: "center" }),
  line(35, O.allergy.y + O.allergy.h / 2, "DRUG ALLERGY", { size: 12, weight: 700, serif: true }),
  box(O.allergy.x, O.allergy.y, O.allergy.w, O.allergy.h, border),
  ...label.rows.flatMap(([, left, , right], i) => [
    line(label.x, label.y + i * label.pitch, left, { size: 9.5, color: "#4a5160" }),
    ...(right ? [line(label.rightX, label.y + i * label.pitch, right, { size: 9.5, color: "#4a5160" })] : []),
  ]),
  line(210, 536, "पुनः परीक्षणको लागि आउँदा यो टिकट लिएर आउनुहोला ।", { size: 10.5, weight: 500, align: "center" }),
  box(24, 550, 372, 1.2, "background:#2c3340"),
  line(394, 562, "TUTH (F) No. 153 A", { size: 11, weight: 700, serif: true, align: "right" }),
];
const reverse = [
  box(back.x, back.header.y, back.w, back.header.h, border),
  line(back.x + back.w - 6, back.header.y + back.header.h / 2, "Follow up / Progress Report", { size: 10.5, align: "right" }),
  box(back.x, back.planBox.y, back.w, back.planBox.h, border),
  line(back.x + 6, back.planBox.y + back.planBox.h / 2, "Rx/ Advice / Plan", { size: 10.5 }),
  line(back.x, back.referY, "If referred", { size: 10.5 }),
  line(back.deptX - 30, back.referY, "Dept:", { size: 10.5 }),
  line(back.urgency.ROUTINE.x, back.referY, "Routine", { size: 10.5 }),
  line(317, back.referY, "/", { size: 10.5 }),
  line(back.urgency.URGENT.x, back.referY, "Urgent", { size: 10.5 }),
  line(back.x, back.signY, "Doctor's Name:", { size: 10.5 }),
  line(back.signX - 28, back.signY, "Sign.", { size: 10.5 }),
];

const data = async (file: string, type: string) => `data:${type};base64,${(await readFile(file)).toString("base64")}`;
const fonts = (await Promise.all([["Deva", "deva"], ["DevaLatin", "deva-latin"]].map(async ([name, file]) =>
  `@font-face{font-family:${name};font-weight:100 900;src:url(${await data(`public/fonts/${file}.woff2`, "font/woff2")})}`))).join("");
const emblemData = await data("assets/tu_emblem.png", "image/png");

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
try {
  const build = async (file: string, title: string, { width, height }: { width: number; height: number }, pages: string[][]) => {
    const tab = await browser.newPage();
    // No lang="ne": it would switch झ to a form the printed letters do not use.
    await tab.setContent(`<!doctype html><html><meta charset="utf-8"><title>${title}</title><style>${fonts}
@page{size:${width}pt ${height}pt;margin:0}
body{margin:0;font-family:Deva,DevaLatin;print-color-adjust:exact}
section{position:relative;width:${width}pt;height:${height - 0.5}pt;overflow:hidden;break-after:page}
section:last-child{break-after:auto}
section>*{position:absolute;margin:0;white-space:nowrap;line-height:1.6}
</style>${pages.map((parts) => `<section>${parts.join("")}</section>`).join("")}</html>`);
    await tab.evaluate(async (src) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      for (const target of document.querySelectorAll<HTMLImageElement>("img[data-color]")) {
        const canvas = document.createElement("canvas");
        [canvas.width, canvas.height] = [image.width, image.height];
        const ctx = canvas.getContext("2d")!;
        ctx.drawImage(image, 0, 0);
        ctx.globalCompositeOperation = "source-in";
        ctx.fillStyle = target.dataset.color!;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        target.src = canvas.toDataURL();
        await target.decode();
      }
      await document.fonts.ready;
    }, emblemData);
    const outside = await tab.$$eval("section", (all) => all.flatMap((section) => {
      const page = section.getBoundingClientRect();
      return [...section.children].filter((part) => {
        const at = part.getBoundingClientRect();
        return at.left < page.left || at.right > page.right || at.top < page.top || at.bottom > page.bottom;
      }).map((part) => part.textContent || part.tagName);
    }));
    if (outside.length) throw new Error(`Runs off the page: ${outside.join(" | ")}`);
    await writeFile(`assets/${file}`, await tab.pdf({ preferCSSPageSize: true, printBackground: true }));
    console.log(`Wrote assets/${file}`);
  };
  await Promise.all([
    build("campus_letter_template.pdf", "Campus letter", C.page, [campus]),
    build("tu_letter_template.pdf", "TU letter", T.page, [tu]),
    build("opd_ticket_template.pdf", "OPD ticket", O.page, [front, reverse]),
  ]);
} finally {
  await browser.close();
}
