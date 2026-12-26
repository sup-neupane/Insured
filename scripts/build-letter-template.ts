/**
 * Builds assets/fsu_letter_template.pdf: the printed text of docs/reference/fsu_letter_scan.pdf as
 * real text, without the blanks. Run it with `bun run letter:template` after changing the text.
 *
 * Chromium shapes the Devanagari. The three A4 pages are layers that the browser puts on one
 * sheet, so the body can move down when the reason needs more than one line.
 */
import { readFile, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { bodyLine, LETTER, OPENING_LINES } from "../src/lib/letter-layout.ts";

type Line = { y: number; text: string; align?: "justify" | "center" | "right"; x?: number };

const body = (texts: string[], from: number): Line[] =>
  texts.map((text, i) => ({ y: bodyLine(from + i), text, align: i < texts.length - 1 ? "justify" : undefined }));

const layers: Line[][] = [
  [
    { y: LETTER.date.y, x: LETTER.date.labelX, text: "मिति :" },
    ...["श्रीमान् क्याम्पस प्रमुख ज्यू,", "पुल्चोक क्याम्पस,", "पुल्चोक, ललितपुर।"]
      .map((text, i) => ({ y: bodyLine(i), text })),
    { y: bodyLine(4), text: "विषय: स्वास्थ्य बीमा सेवाको लागि अनुरोध", align: "center" },
    { y: bodyLine(6), text: "महोदय," },
    { y: bodyLine(OPENING_LINES - 1), text: "उपरोक्त विषयमा, एउटा दुखद घटनाको जानकारी गराउनको लागि म यो पत्र लेख्दैछु ।", align: "justify" },
  ],
  [
    ...body([
      "अप्ठ्यारो बनाएको छ। क्याम्पस समुदायको सदस्यको रूपमा, मैले हाम्रो सम्मानित संस्थाले प्रदान",
      "गरेको सहयोग र स्रोतहरूको सधैं कदर गर्दछु। मैले अहिले सामना गरिरहेको अप्रत्याशित चिकित्सा",
      "अवस्थाले मलाई त्रिभुवन विश्वविद्यालय स्वास्थ्य बीमा सेवाको महत्त्व महसुस गराएको छ।",
    ], 10),
    ...body([
      "\u00a0त्रिभुवन विश्वविद्यालयले विद्यार्थीहरूको लागि स्वास्थ्य बीमा योजनाहरू प्रदान गर्दछ, र आवश्यक",
      "चिकित्सा खर्चहरू प्राप्त गर्नमा म तपाईंको सहयोग खोज्दै छु। स्वास्थ्यलाभ प्रक्रियामा चिकित्सा",
      "परामर्श साथै निदान परीक्षण समावेश हुन सक्छ, ती सबैले धेरै लागत खर्च गर्न सक्छ। स्वास्थ्य",
      "बीमा सेवाले मेरो चिकित्सा हेरचाहसँग सम्बन्धित आर्थिक बोझलाई धेरै कम गर्नेछ।",
    ], 14),
    ...body([
      "मलाई त्रिभुवन विश्वविद्यालय बीमा सेवा लिनका निम्ति क्याम्पस सिफरिश पत्र प्रक्रियालाई द्रुत",
      "गतिमा अघि बढाउनमा तपाईंको सहयोगको लागि म विनम्र अनुरोध गर्दछु। हाम्रो विश्वविद्यालयले",
      "आफ्ना विद्यार्थीहरूलाई प्रदान गरेको निरन्तर सहयोगको लागि म कृतज्ञ छु, र म विश्वास गर्छु कि",
      "तपाईंको सहयोगले म यो चुनौतीपूर्ण समयलाई अझ सहज रूपमा सामना गर्न सक्छु।",
    ], 19),
  ],
  [{ y: LETTER.closingY, text: "भवदीय,", align: "right" }],
];

const font = async (file: string) =>
  `data:font/woff2;base64,${(await readFile(`public/fonts/${file}`)).toString("base64")}`;

const { page, left, right, size, color } = LETTER;
const line = ({ y, text, align, x }: Line) => `<p style="top:${y - 15}pt;left:${x ?? left}pt;width:${right - (x ?? left)}pt;${
  align === "justify" ? "text-align:justify;text-align-last:justify" : `text-align:${align ?? "left"};white-space:nowrap`
}">${text}</p>`;

// No lang="ne": it would switch झ to a form the printed letter does not use.
const html = `<!doctype html><html><meta charset="utf-8"><title>FSU letter</title><style>
@font-face{font-family:Deva;font-weight:100 900;src:url(${await font("deva.woff2")})}
@font-face{font-family:DevaLatin;font-weight:100 900;src:url(${await font("deva-latin.woff2")})}
@page{size:${page.width}pt ${page.height}pt;margin:0}
body{margin:0;font:400 ${size}pt/30pt Deva,DevaLatin;color:${color}}
section{position:relative;height:${page.height - 0.5}pt;overflow:hidden;break-after:page}
section:last-child{break-after:auto}
p{position:absolute;margin:0}
</style>${layers.map((lines) => `<section>${lines.map(line).join("")}</section>`).join("")}</html>`;

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
try {
  const tab = await browser.newPage();
  await tab.setContent(html);
  await tab.evaluate(() => document.fonts.ready);
  // A line that no longer fits would wrap onto the next one.
  const wrapped = await tab.$$eval("p", (all) => all.filter((p) => p.scrollWidth > p.clientWidth + 1 || p.offsetHeight > 45)
    .map((p) => p.textContent));
  if (wrapped.length) throw new Error(`Does not fit on one line: ${wrapped.join(" | ")}`);
  await writeFile("assets/fsu_letter_template.pdf", await tab.pdf({ preferCSSPageSize: true }));
} finally {
  await browser.close();
}
console.log("Wrote assets/fsu_letter_template.pdf");
